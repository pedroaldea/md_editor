import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState
} from "react";
import {
  applyHtmlEdits,
  HtmlEditSession,
  prepareHtmlDocument,
  type HtmlEditResult,
  type HtmlTextChange,
  type PreparedHtmlDocument
} from "../lib/htmlEditing";

export interface HtmlEditPaneHandle {
  /** Saves pending text changes. Resolves true when nothing is left unsaved. */
  save: () => Promise<boolean>;
  isDirty: () => boolean;
}

export interface HtmlEditPaneProps {
  path: string;
  content: string;
  mtimeMs: number | null;
  onClose: () => void;
  /** Writes the document; returns the new modification time. */
  saveContent: (path: string, content: string, expectedMtimeMs: number | null) => Promise<number | null>;
  /** Keeps a copy of the untouched file before the first save. */
  backupOriginal?: (path: string, content: string) => Promise<void>;
  /** Serves the instrumented document from its own origin (desktop app); returns the frame URL. */
  stageDocument?: (path: string, html: string) => Promise<string>;
  onDirtyChange?: (dirty: boolean) => void;
  onStatusChange?: (message: string) => void;
}

interface HistoryEntry {
  seq: number;
  changes: HtmlTextChange[];
}

type RuntimeMessage = {
  source?: string;
  token?: string;
  type?: string;
  seq?: number;
  tag?: number | null;
  literal?: number | null;
  oldText?: string;
  newText?: string;
  text?: string;
  editable?: number;
  message?: string;
  request?: number;
  command?: string;
};

const fileNameOf = (path: string): string => path.split(/[\\/]/).pop() ?? path;

const editsSignature = (edits: ReadonlyMap<number, string>): string =>
  JSON.stringify([...edits.entries()].sort((a, b) => a[0] - b[0]));

const clip = (text: string, max = 90): string => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};

const EDIT_REFUSALS: Record<Exclude<HtmlEditResult, { ok: true }>["reason"], string> = {
  unknown: "That change could not be matched to the file, so it was undone.",
  unsafe: "That block mixes text with code, so it can't be edited here.",
  "out-of-date": "That text changed on screen since it was loaded, so the edit was undone."
};

const LITERAL_REFUSALS: Record<string, string> = {
  "too-short": "That text is too short to locate safely in the file.",
  "not-found": "This text is calculated by the page itself, so it can't be edited here.",
  ambiguous: "That text appears more than once in the file, so it can't be changed from here.",
  protected: "That text sits inside code that can't be edited safely."
};

const HtmlEditPane = forwardRef<HtmlEditPaneHandle, HtmlEditPaneProps>(function HtmlEditPane(
  { path, content, mtimeMs, onClose, saveContent, backupOriginal, stageDocument, onDirtyChange, onStatusChange },
  ref
) {
  const prepared: PreparedHtmlDocument = useMemo(() => prepareHtmlDocument(content), [content]);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [frameUrl, setFrameUrl] = useState<string | null>(null);
  const [frameError, setFrameError] = useState<string | null>(null);
  const [editing, setEditing] = useState(true);
  const [editableCount, setEditableCount] = useState<number | null>(null);
  const session = useMemo(() => new HtmlEditSession(prepared), [prepared]);
  // Bumped after every session change so the toolbar re-renders.
  const [revision, setRevision] = useState(0);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [savedSignature, setSavedSignature] = useState("[]");
  const [notice, setNotice] = useState<string | null>(null);
  const [showChanges, setShowChanges] = useState(false);
  const [saving, setSaving] = useState(false);
  const mtimeRef = useRef<number | null>(mtimeMs);
  const backedUpRef = useRef(false);
  // The session and these refs are read synchronously: a save can arrive in the
  // same tick as the edit it must include (⌘S pressed while a block is open).
  const savedSignatureRef = useRef(savedSignature);
  const historyRef = useRef(history);
  historyRef.current = history;
  const isDirtyNow = useCallback(
    () => editsSignature(session.edits) !== savedSignatureRef.current,
    [session]
  );
  const edits = session.edits;
  const dirty = isDirtyNow();

  useEffect(() => {
    mtimeRef.current = mtimeMs;
    backedUpRef.current = false;
    savedSignatureRef.current = "[]";
    historyRef.current = [];
    setHistory([]);
    setSavedSignature("[]");
    setNotice(null);
    setEditableCount(null);
  }, [content, mtimeMs]);

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  // Desktop: serve the document from its own origin so its scripts, fonts and relative files load.
  useEffect(() => {
    let cancelled = false;
    setFrameUrl(null);
    setFrameError(null);
    if (!stageDocument) {
      return;
    }
    stageDocument(path, prepared.instrumented)
      .then((url) => {
        if (!cancelled) setFrameUrl(url);
      })
      .catch((error: unknown) => {
        if (!cancelled) setFrameError(error instanceof Error ? error.message : String(error));
      });
    return () => {
      cancelled = true;
    };
  }, [path, prepared, stageDocument]);

  const postToFrame = useCallback(
    (message: Record<string, unknown>) => {
      frameRef.current?.contentWindow?.postMessage({ ...message, token: prepared.token }, "*");
    },
    [prepared.token]
  );

  useEffect(() => {
    postToFrame({ type: "mode", editing });
  }, [editing, postToFrame]);

  const recordResult = useCallback(
    (seq: number, result: HtmlEditResult) => {
      if (!result.ok) {
        postToFrame({ type: "applied", seq, ok: false });
        setNotice(EDIT_REFUSALS[result.reason]);
        return;
      }
      postToFrame({ type: "applied", seq, ok: true, texts: result.texts });
      if (result.changes.length > 0) {
        historyRef.current = [...historyRef.current, { seq, changes: result.changes }];
        setHistory(historyRef.current);
      }
      setRevision((value) => value + 1);
      setNotice(null);
    },
    [postToFrame]
  );

  const undo = useCallback(() => {
    const current = historyRef.current;
    const last = current[current.length - 1];
    if (!last) return;
    historyRef.current = current.slice(0, -1);
    setHistory(historyRef.current);
    const texts = session.revert(last.changes);
    postToFrame({ type: "undo", seq: last.seq, texts });
    setRevision((value) => value + 1);
  }, [postToFrame, session]);

  const save = useCallback(async (): Promise<boolean> => {
    if (!isDirtyNow()) return true;
    setSaving(true);
    const snapshot = new Map(session.edits);
    try {
      if (backupOriginal && !backedUpRef.current) {
        await backupOriginal(path, prepared.source);
        backedUpRef.current = true;
      }
      const output = applyHtmlEdits(prepared, snapshot);
      mtimeRef.current = await saveContent(path, output, mtimeRef.current);
      savedSignatureRef.current = editsSignature(snapshot);
      setSavedSignature(savedSignatureRef.current);
      const count = snapshot.size;
      onStatusChange?.(`Saved ${count} text change${count === 1 ? "" : "s"} to ${fileNameOf(path)}`);
      return true;
    } catch (error) {
      const message =
        typeof error === "object" && error && "message" in error
          ? String((error as { message: unknown }).message)
          : String(error);
      setNotice(`Could not save: ${message}`);
      onStatusChange?.("Could not save HTML");
      return false;
    } finally {
      setSaving(false);
    }
  }, [backupOriginal, isDirtyNow, onStatusChange, path, prepared, saveContent, session]);

  useImperativeHandle(ref, () => ({ save, isDirty: isDirtyNow }), [isDirtyNow, save]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frameRef.current?.contentWindow) return;
      const data = event.data as RuntimeMessage;
      if (!data || data.source !== "md-editor-html" || data.token !== prepared.token) return;
      switch (data.type) {
        case "ready":
          setEditableCount(typeof data.editable === "number" ? data.editable : null);
          postToFrame({ type: "mode", editing });
          break;
        case "mapped":
          setEditableCount(typeof data.editable === "number" ? data.editable : null);
          break;
        case "edit": {
          if (typeof data.seq !== "number") break;
          const oldText = data.oldText ?? "";
          const newText = data.newText ?? "";
          const result =
            typeof data.tag === "number"
              ? session.editTag(data.tag, oldText, newText)
              : typeof data.literal === "number"
                ? session.editLiteral(data.literal, oldText, newText)
                : ({ ok: false, reason: "unknown" } as const);
          recordResult(data.seq, result);
          break;
        }
        case "resolve": {
          const result = session.resolveLiteral(data.text ?? "");
          if (result.ok) {
            postToFrame({ type: "resolved", request: data.request, id: result.segment.id });
          } else {
            postToFrame({ type: "resolved", request: data.request, id: null });
            setNotice(LITERAL_REFUSALS[result.reason]);
          }
          break;
        }
        case "notice":
          setNotice(data.message ?? null);
          break;
        case "command":
          if (data.command === "save") void save();
          if (data.command === "undo") undo();
          if (data.command === "toggle-mode") setEditing((value) => !value);
          break;
        default:
          break;
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [editing, postToFrame, prepared, recordResult, save, session, undo]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey)) return;
      const key = event.key.toLowerCase();
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      if (key === "z" && !event.shiftKey && history.length > 0) {
        event.preventDefault();
        undo();
      } else if (key === "e") {
        event.preventDefault();
        setEditing((value) => !value);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [history.length, undo]);

  const changeList = useMemo(
    () =>
      [...edits.entries()]
        .map(([id, text]) => ({ id, before: prepared.segments[id]?.text ?? "", after: text }))
        .sort((a, b) => (prepared.segments[a.id]?.start ?? 0) - (prepared.segments[b.id]?.start ?? 0)),
    // `edits` is the session's live map: `revision` is what changes after each edit.
    [edits, prepared, revision]
  );

  const frameProps = stageDocument
    ? frameUrl
      ? { src: frameUrl }
      : null
    : { srcDoc: prepared.instrumented };

  return (
    <section className={`html-edit-pane${editing ? " is-editing" : ""}`} aria-label="HTML text editor">
      <header className="html-edit-toolbar">
        <div className="html-edit-title">
          <span className="html-edit-eyebrow">HTML · {editing ? "EDIT TEXT" : "PRESENT"}</span>
          <strong title={path}>{fileNameOf(path)}</strong>
        </div>
        <div className="html-edit-controls">
          <div className="html-edit-mode" role="group" aria-label="Mode">
            <button type="button" aria-pressed={editing} onClick={() => setEditing(true)} title="Click any text to change it (⌘E)">
              Edit text
            </button>
            <button type="button" aria-pressed={!editing} onClick={() => setEditing(false)} title="Use the page normally: slides, buttons, links (⌘E)">
              Present
            </button>
          </div>
          <button type="button" onClick={undo} disabled={history.length === 0} title="Undo last change (⌘Z)">
            Undo
          </button>
          <button
            type="button"
            onClick={() => setShowChanges((value) => !value)}
            disabled={edits.size === 0}
            aria-expanded={showChanges}
          >
            Changes {edits.size > 0 ? `(${edits.size})` : ""}
          </button>
          <button type="button" className="html-edit-save" onClick={() => void save()} disabled={!dirty || saving} title="Save (⌘S)">
            {saving ? "Saving…" : dirty ? "Save" : "Saved"}
          </button>
          <button type="button" onClick={onClose} title="Close this HTML file">
            Close
          </button>
        </div>
      </header>

      {editing ? (
        <p className="html-edit-hint" role="status">
          {notice ??
            (editableCount === 0
              ? "No editable text found yet. Text drawn by scripts can still be clicked; it is matched against the file."
              : "Click any text to change it. Enter keeps the change, Esc cancels. Only the text you change is written back.")}
        </p>
      ) : notice ? (
        <p className="html-edit-hint" role="status">{notice}</p>
      ) : null}

      {showChanges && edits.size > 0 ? (
        <div className="html-edit-changes" role="region" aria-label="Pending changes">
          <ol>
            {changeList.map((change) => (
              <li key={change.id}>
                <del>{clip(change.before)}</del>
                <ins>{clip(change.after) || "(empty)"}</ins>
              </li>
            ))}
          </ol>
        </div>
      ) : null}

      <div className="html-edit-stage">
        {frameError ? (
          <p className="html-edit-error" role="alert">Could not show this file: {frameError}</p>
        ) : frameProps ? (
          <iframe
            ref={frameRef}
            key={prepared.token}
            title={`HTML document ${fileNameOf(path)}`}
            className="html-edit-frame"
            sandbox="allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox"
            {...frameProps}
          />
        ) : (
          <p className="html-edit-loading" role="status">Loading…</p>
        )}
      </div>
    </section>
  );
});

export default HtmlEditPane;

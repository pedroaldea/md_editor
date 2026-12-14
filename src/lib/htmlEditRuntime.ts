/**
 * Runtime injected into the edited HTML document (inside a sandboxed iframe).
 *
 * It must stay fully self-contained: it is serialised with Function#toString
 * and executed inside the user's document, so it may not reference anything
 * from module scope. It talks to the host only through postMessage.
 *
 * Editing works on whole blocks: the runtime reports a block's text before and
 * after the user edits it, and the host maps the difference onto the source.
 * That keeps working when the page's own scripts split, wrap or re-render the
 * text nodes after load.
 */

export interface HtmlEditRuntimeConfig {
  token: string;
  marker: string;
  /** Static text content of each marked element, keyed by its marker value. */
  texts: Record<string, string>;
}

export function htmlEditRuntime(config: HtmlEditRuntimeConfig): void {
  const win = window;
  const doc = document;
  const token = config.token;
  const marker = config.marker;
  const texts = new Map<string, string>(Object.entries(config.texts));

  // Sandboxed (opaque-origin) documents cannot use Web Storage; give decks an in-memory stand-in.
  const shimStorage = (name: "localStorage" | "sessionStorage"): void => {
    try {
      void win[name].length;
    } catch {
      const data = new Map<string, string>();
      const storage = {
        get length() {
          return data.size;
        },
        key: (index: number) => Array.from(data.keys())[index] ?? null,
        getItem: (key: string) => (data.has(key) ? (data.get(key) as string) : null),
        setItem: (key: string, value: string) => void data.set(String(key), String(value)),
        removeItem: (key: string) => void data.delete(key),
        clear: () => data.clear()
      };
      try {
        Object.defineProperty(win, name, { value: storage, configurable: true });
      } catch {
        // Leave the native accessor in place.
      }
    }
  };
  shimStorage("localStorage");
  shimStorage("sessionStorage");

  const post = (message: Record<string, unknown>): void => {
    win.parent.postMessage({ ...message, token, source: "md-editor-html" }, "*");
  };

  const normalize = (text: string): string => text.replace(/\r\n?/g, "\n");
  const isBlank = (text: string): boolean => text.replace(/[\s ]/g, "") === "";

  // ---------------------------------------------------------------- overlay
  const style = doc.createElement("style");
  style.textContent =
    "[data-mde-hover]{cursor:text!important}" +
    "[data-mde-active]{outline:none!important;caret-color:auto}" +
    ".mde-box{position:fixed;z-index:2147483646;pointer-events:none;border-radius:3px;" +
    "box-sizing:border-box;transition:opacity .12s;opacity:0}" +
    ".mde-box.on{opacity:1}" +
    ".mde-hover{border:1.5px dashed #FFB612;background:rgba(255,182,18,.07)}" +
    ".mde-active{border:2px solid #FFB612;box-shadow:0 0 0 4px rgba(255,182,18,.22)}" +
    ".mde-input{position:fixed;z-index:2147483647;font:14px -apple-system,system-ui,sans-serif;" +
    "padding:4px 6px;border:2px solid #FFB612;border-radius:4px;background:#fff;color:#111;" +
    "box-shadow:0 6px 20px rgba(0,0,0,.25);outline:none}";

  const hoverBox = doc.createElement("div");
  hoverBox.className = "mde-box mde-hover";
  const activeBox = doc.createElement("div");
  activeBox.className = "mde-box mde-active";

  const mountChrome = (): void => {
    const root = doc.documentElement;
    if (!style.isConnected) root.appendChild(style);
    if (!hoverBox.isConnected) root.appendChild(hoverBox);
    if (!activeBox.isConnected) root.appendChild(activeBox);
  };

  const isChrome = (element: Element): boolean =>
    element === hoverBox || element === activeBox || element === style || element.classList.contains("mde-input");

  const place = (box: HTMLElement, element: Element | null): void => {
    if (!element || !element.isConnected) {
      box.classList.remove("on");
      return;
    }
    const rect = element.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      box.classList.remove("on");
      return;
    }
    box.style.left = rect.left - 4 + "px";
    box.style.top = rect.top - 3 + "px";
    box.style.width = rect.width + 8 + "px";
    box.style.height = rect.height + 6 + "px";
    box.classList.add("on");
  };

  // ---------------------------------------------------------------- picking
  const isSvg = (element: Element): boolean =>
    typeof SVGElement !== "undefined" && element instanceof SVGElement;

  const elementOf = (target: EventTarget | null): Element | null =>
    target instanceof Element ? target : target instanceof Node ? target.parentElement : null;

  /** A marked element whose live text still equals what the file says it holds. */
  const matchesSource = (element: Element): boolean => {
    const tag = element.getAttribute(marker);
    return tag !== null && texts.get(tag) === normalize(element.textContent ?? "");
  };

  const editableCount = (): number =>
    Array.from(doc.querySelectorAll("[" + marker + "]")).filter(matchesSource).length;

  interface Pick {
    host: Element;
    tag: number | null;
  }

  const pickHost = (target: EventTarget | null): Pick | null => {
    let element = elementOf(target);
    if (!element || isChrome(element)) return null;
    for (let hops = 0; element && hops < 5; hops += 1) {
      if (element === doc.body || element === doc.documentElement) break;
      if (matchesSource(element)) {
        let host = element;
        if (!isSvg(host)) {
          // Grow from an inline fragment (<b>, <span>, <a>) to the sentence that holds it.
          for (let depth = 0; depth < 4; depth += 1) {
            const parent = host.parentElement;
            if (!parent || parent === doc.body || isSvg(parent) || !matchesSource(parent)) break;
            if (!win.getComputedStyle(host).display.startsWith("inline")) break;
            host = parent;
          }
        } else if (host.childElementCount > 0) {
          return null;
        }
        return { host, tag: Number(host.getAttribute(marker)) };
      }
      element = element.parentElement;
    }
    // Text a script rendered: the host will look for it in the source.
    element = elementOf(target);
    for (let hops = 0; element && hops < 3; hops += 1) {
      if (element === doc.body || element === doc.documentElement || isChrome(element)) return null;
      if (element.childElementCount === 0 && !isBlank(element.textContent ?? "")) {
        return { host: element, tag: null };
      }
      element = element.parentElement;
    }
    return null;
  };

  // ---------------------------------------------------------------- state
  let editing = false;
  let hovered: Element | null = null;
  let seq = 0;

  interface ActiveEdit {
    seq: number;
    host: Element;
    tag: number | null;
    literal: number | null;
    oldText: string;
    html: string;
    previousEditable: string | null;
    previousUserSelect: string;
    input: HTMLInputElement | null;
  }
  let active: ActiveEdit | null = null;
  /** Pre-edit markup of every block edit not yet undone, for undo and refusals. */
  const snapshots = new Map<number, { host: Element; html: string }>();

  const setHovered = (element: Element | null): void => {
    if (hovered === element) return;
    hovered?.removeAttribute("data-mde-hover");
    hovered = element;
    hovered?.setAttribute("data-mde-hover", "");
    place(hoverBox, hovered && hovered !== active?.host ? hovered : null);
  };

  const finishEdit = (keep: boolean): void => {
    const current = active;
    if (!current) return;
    active = null;
    const { host } = current;
    place(activeBox, null);
    host.removeAttribute("data-mde-active");

    let newText: string;
    if (current.input) {
      newText = current.input.value.replace(/[\r\n]+/g, " ");
      current.input.remove();
      if (keep && newText !== current.oldText) host.textContent = newText;
    } else {
      if (current.previousEditable === null) host.removeAttribute("contenteditable");
      else host.setAttribute("contenteditable", current.previousEditable);
      (host as HTMLElement).style.userSelect = current.previousUserSelect;
      (host as HTMLElement).style.setProperty("-webkit-user-select", current.previousUserSelect);
      newText = normalize(host.textContent ?? "").replace(/\n+/g, " ");
      if (!keep && newText !== current.oldText) host.innerHTML = current.html;
    }

    if (!keep || newText === current.oldText) return;
    snapshots.set(current.seq, { host, html: current.html });
    post({
      type: "edit",
      seq: current.seq,
      tag: current.tag,
      literal: current.literal,
      oldText: current.oldText,
      newText
    });
  };

  const placeCaret = (x: number, y: number, host: Element): void => {
    const anyDoc = doc as Document & {
      caretRangeFromPoint?: (x: number, y: number) => Range | null;
      caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
    };
    let range: Range | null = null;
    if (anyDoc.caretRangeFromPoint) {
      range = anyDoc.caretRangeFromPoint(x, y);
    } else if (anyDoc.caretPositionFromPoint) {
      const position = anyDoc.caretPositionFromPoint(x, y);
      if (position) {
        range = doc.createRange();
        range.setStart(position.offsetNode, position.offset);
      }
    }
    if (range && host.contains(range.startContainer)) {
      const selection = win.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
  };

  const startEdit = (pick: Pick, literal: number | null, x: number, y: number): void => {
    const { host, tag } = pick;
    setHovered(null);
    seq += 1;
    const oldText = normalize(host.textContent ?? "");

    if (isSvg(host)) {
      const input = doc.createElement("input");
      input.className = "mde-input";
      input.value = oldText;
      const rect = host.getBoundingClientRect();
      input.style.left = Math.max(4, rect.left - 6) + "px";
      input.style.top = Math.max(4, rect.top - 6) + "px";
      input.style.width = Math.max(120, rect.width + 40) + "px";
      doc.documentElement.appendChild(input);
      active = {
        seq, host, tag, literal, oldText,
        html: host.innerHTML,
        previousEditable: null,
        previousUserSelect: "",
        input
      };
      input.addEventListener("blur", () => {
        if (active?.input === input) finishEdit(true);
      });
      input.focus();
      input.select();
      return;
    }

    const element = host as HTMLElement;
    active = {
      seq, host, tag, literal, oldText,
      html: host.innerHTML,
      previousEditable: host.getAttribute("contenteditable"),
      previousUserSelect: element.style.userSelect,
      input: null
    };
    host.setAttribute("data-mde-active", "");
    element.style.userSelect = "text";
    element.style.setProperty("-webkit-user-select", "text");
    try {
      element.contentEditable = "plaintext-only";
    } catch {
      element.contentEditable = "true";
    }
    if (element.contentEditable !== "plaintext-only") element.contentEditable = "true";
    element.focus({ preventScroll: true });
    placeCaret(x, y, host);
    place(activeBox, host);
  };

  let requestSeq = 0;
  let pending: { request: number; pick: Pick; text: string; x: number; y: number } | null = null;

  // ---------------------------------------------------------------- events
  const swallow = (event: Event): void => {
    event.stopPropagation();
    event.stopImmediatePropagation();
  };

  const insideActive = (target: EventTarget | null): boolean =>
    !!active && target instanceof Node && (active.host.contains(target) || active.input === target);

  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "touchstart", "touchend", "dblclick"]) {
    win.addEventListener(
      type,
      (event) => {
        if (!editing) return;
        swallow(event);
        if (insideActive(event.target)) return;
        if ((type === "mousedown" || type === "pointerdown") && pickHost(event.target)) {
          event.preventDefault();
        }
      },
      true
    );
  }

  win.addEventListener(
    "click",
    (event) => {
      if (!editing) return;
      swallow(event);
      if (insideActive(event.target)) {
        if ((event.target as Element).closest?.("a")) event.preventDefault();
        return;
      }
      event.preventDefault();
      finishEdit(true);
      const pick = pickHost(event.target);
      if (!pick) return;
      if (pick.tag !== null) {
        startEdit(pick, null, event.clientX, event.clientY);
        return;
      }
      requestSeq += 1;
      const text = normalize(pick.host.textContent ?? "");
      pending = { request: requestSeq, pick, text, x: event.clientX, y: event.clientY };
      post({ type: "resolve", request: requestSeq, text });
    },
    true
  );

  win.addEventListener(
    "mousemove",
    (event) => {
      if (!editing || active?.input) return;
      const host = pickHost(event.target)?.host ?? null;
      setHovered(host && host !== active?.host ? host : null);
    },
    true
  );

  const isCommand = (event: KeyboardEvent): boolean => event.metaKey || event.ctrlKey;

  win.addEventListener(
    "keydown",
    (event) => {
      const key = event.key.toLowerCase();
      if (isCommand(event) && key === "s") {
        event.preventDefault();
        swallow(event);
        finishEdit(true);
        post({ type: "command", command: "save" });
        return;
      }
      if (isCommand(event) && key === "e") {
        event.preventDefault();
        swallow(event);
        finishEdit(true);
        post({ type: "command", command: "toggle-mode" });
        return;
      }
      if (!active) {
        if (editing && isCommand(event) && key === "z" && !event.shiftKey) {
          event.preventDefault();
          swallow(event);
          post({ type: "command", command: "undo" });
        }
        return;
      }
      swallow(event);
      if (event.key === "Enter" && !event.isComposing) {
        event.preventDefault();
        finishEdit(true);
      } else if (event.key === "Escape") {
        event.preventDefault();
        finishEdit(false);
      }
    },
    true
  );

  for (const type of ["keyup", "keypress"]) {
    win.addEventListener(type, (event) => {
      if (active) swallow(event);
    }, true);
  }

  win.addEventListener(
    "paste",
    (event) => {
      if (!active || active.input) return;
      event.preventDefault();
      const text = (event.clipboardData?.getData("text/plain") ?? "").replace(/\s*[\r\n]+\s*/g, " ");
      doc.execCommand("insertText", false, text);
    },
    true
  );

  win.addEventListener("drop", (event) => {
    if (active) event.preventDefault();
  }, true);

  const reposition = (): void => {
    if (active && !active.input) place(activeBox, active.host);
    place(hoverBox, hovered);
  };
  win.addEventListener("scroll", reposition, true);
  win.addEventListener("resize", reposition);

  const mergeTexts = (updates: Record<string, string> | undefined): void => {
    if (!updates) return;
    for (const [tag, text] of Object.entries(updates)) texts.set(tag, text);
  };

  const restore = (key: number): void => {
    const snapshot = snapshots.get(key);
    snapshots.delete(key);
    if (snapshot && snapshot.host.isConnected) snapshot.host.innerHTML = snapshot.html;
  };

  win.addEventListener("message", (event: MessageEvent) => {
    if (event.source !== win.parent) return;
    const data = event.data as {
      token?: string;
      type?: string;
      editing?: boolean;
      seq?: number;
      ok?: boolean;
      texts?: Record<string, string>;
      request?: number;
      id?: number | null;
    };
    if (!data || data.token !== token) return;
    if (data.type === "mode") {
      editing = !!data.editing;
      mountChrome();
      if (!editing) {
        finishEdit(true);
        setHovered(null);
      }
      doc.documentElement.toggleAttribute("data-mde-editing", editing);
      post({ type: "mapped", editable: editableCount() });
    } else if (data.type === "applied" && typeof data.seq === "number") {
      if (data.ok) mergeTexts(data.texts);
      else restore(data.seq);
    } else if (data.type === "undo" && typeof data.seq === "number") {
      restore(data.seq);
      mergeTexts(data.texts);
    } else if (data.type === "resolved") {
      const current = pending;
      if (!current || current.request !== data.request) return;
      pending = null;
      if (typeof data.id !== "number" || !editing || !current.pick.host.isConnected) return;
      if (normalize(current.pick.host.textContent ?? "") !== current.text) return;
      finishEdit(true);
      startEdit(current.pick, data.id, current.x, current.y);
    }
  });

  const announce = (): void => {
    mountChrome();
    post({ type: "ready", editable: editableCount() });
  };
  if (doc.readyState === "loading") {
    doc.addEventListener("DOMContentLoaded", announce, { once: true });
  } else {
    announce();
  }
}

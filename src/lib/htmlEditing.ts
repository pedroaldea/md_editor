/**
 * Visual text editing for standalone HTML documents (slide decks, reports).
 *
 * The original source is never re-serialised. We tokenise it once, record the
 * exact byte range of every visible text run, and on save splice only the runs
 * the user changed back into the untouched source. Scripts, styles, embedded
 * images and markup stay byte-for-byte identical.
 */
import { htmlEditRuntime, type HtmlEditRuntimeConfig } from "./htmlEditRuntime";

export interface HtmlTextUnit {
  /** Raw source text for this unit (a single character or a whole entity). */
  raw: string;
  /** Decoded text the unit produces in the DOM. */
  text: string;
}

export interface HtmlTextSegment {
  id: number;
  /** Source offsets [start, end) of the raw text in the original document. */
  start: number;
  end: number;
  /** Decoded text with CRLF normalised to LF, as the DOM exposes it. */
  text: string;
  units: HtmlTextUnit[];
  crlf: boolean;
  /**
   * "markup": a text run of the static HTML (edited unit by unit).
   * Others: a literal found by searching the source for text a script rendered;
   * the whole literal is replaced, escaped for where it sits.
   */
  kind: "markup" | HtmlLiteralContext;
  /** Tagged elements whose text content includes this run. */
  tags: number[];
  /** For literals: whitespace around the DOM text that is not part of the source literal. */
  lead?: string;
  trail?: string;
}

export type HtmlLiteralContext = "html" | "js" | "json";

interface RawTextRange {
  start: number;
  end: number;
  context: HtmlLiteralContext | "blocked";
}

export interface HtmlTaggedElement {
  /** Ids of every text run inside the element, in document order. */
  runIds: number[];
  /** True when the element holds content (scripts, styles…) whose text we do not track. */
  unsafe: boolean;
}

export interface PreparedHtmlDocument {
  source: string;
  /** Every text run (markup) plus literals resolved later. Index === id. */
  segments: HtmlTextSegment[];
  /** Elements that carry the marker attribute, keyed by start-tag index. */
  tags: Map<number, HtmlTaggedElement>;
  /** Source with marker attributes and the editing runtime injected; for display only. */
  instrumented: string;
  token: string;
  asciiOnly: boolean;
  rawRanges: RawTextRange[];
}

export type HtmlEdits = ReadonlyMap<number, string>;

export const HTML_EDIT_MARKER = "data-mde";

const VOID_ELEMENTS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta",
  "param", "source", "track", "wbr"
]);
/** Elements whose content is not markup; their text is never offered for editing. */
const RAW_TEXT_ELEMENTS = new Set([
  "script", "style", "textarea", "title", "noscript", "xmp", "iframe", "noembed", "noframes", "plaintext"
]);
/** Elements whose descendants are not user-visible prose. */
const NON_PROSE_ELEMENTS = new Set(["template", "head"]);

const ENTITY_PATTERN = /&(?:#[0-9]+|#[xX][0-9a-fA-F]+|[A-Za-z][A-Za-z0-9]*);/y;

const entityCache = new Map<string, string>();

export type EntityDecoder = (entity: string) => string;

export const domEntityDecoder: EntityDecoder = (entity) => {
  const cached = entityCache.get(entity);
  if (cached !== undefined) {
    return cached;
  }
  const textarea = document.createElement("textarea");
  textarea.innerHTML = entity;
  const decoded = textarea.value;
  entityCache.set(entity, decoded);
  return decoded;
};

const splitUnits = (raw: string, decode: EntityDecoder): HtmlTextUnit[] => {
  const units: HtmlTextUnit[] = [];
  let index = 0;
  while (index < raw.length) {
    if (raw[index] === "&") {
      ENTITY_PATTERN.lastIndex = index;
      const match = ENTITY_PATTERN.exec(raw);
      if (match) {
        units.push({ raw: match[0], text: decode(match[0]) });
        index += match[0].length;
        continue;
      }
    }
    if (raw[index] === "\r" && raw[index + 1] === "\n") {
      units.push({ raw: "\r\n", text: "\n" });
      index += 2;
      continue;
    }
    const codePoint = raw.codePointAt(index) ?? 0;
    const char = String.fromCodePoint(codePoint);
    units.push({ raw: char, text: char === "\r" ? "\n" : char });
    index += char.length;
  }
  return units;
};

const isBlank = (text: string): boolean => text.replace(/[\s\u00a0]/g, "") === "";

interface ScanResult {
  segments: HtmlTextSegment[];
  tags: Map<number, HtmlTaggedElement>;
  /** Source offset of the `>` (or `/>`) that closes each tagged start tag. */
  markerOffsets: Map<number, number>;
  headInsertOffset: number;
  rawRanges: RawTextRange[];
}

/** Elements the HTML parser closes implicitly when a sibling of the same kind opens. */
const SELF_SIBLING_CLOSE = new Set(["li", "dt", "dd", "tr", "td", "th", "option", "p"]);
const CLOSES_P = new Set([
  "address", "article", "aside", "blockquote", "details", "div", "dl", "fieldset", "figcaption",
  "figure", "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "main", "menu",
  "nav", "ol", "p", "pre", "section", "table", "ul"
]);

interface OpenElement {
  name: string;
  tag: number;
  prose: boolean;
  runIds: number[];
  hasDirectText: boolean;
  unsafe: boolean;
}

const scanHtml = (source: string, decode: EntityDecoder): ScanResult => {
  const segments: HtmlTextSegment[] = [];
  const tagCloseOffset = new Map<number, number>();
  const stack: OpenElement[] = [];
  const closed: OpenElement[] = [];
  const rawRanges: RawTextRange[] = [];
  let tagIndex = 0;
  let headInsertOffset = -1;
  let htmlOpenEnd = -1;
  let doctypeEnd = 0;
  let index = 0;
  let textStart = 0;

  const flushText = (end: number): void => {
    if (end <= textStart) {
      return;
    }
    const parent = stack[stack.length - 1];
    if (!parent || !parent.prose) {
      return;
    }
    const raw = source.slice(textStart, end);
    const units = splitUnits(raw, decode);
    const text = units.map((unit) => unit.text).join("");
    const id = segments.length;
    segments.push({
      id,
      start: textStart,
      end,
      text,
      units,
      crlf: raw.includes("\r\n"),
      kind: "markup",
      tags: []
    });
    for (const open of stack) {
      open.runIds.push(id);
    }
    if (!isBlank(text)) {
      parent.hasDirectText = true;
    }
  };

  const popTo = (depth: number): void => {
    while (stack.length > depth) {
      closed.push(stack.pop() as OpenElement);
    }
  };

  while (index < source.length) {
    const lt = source.indexOf("<", index);
    if (lt === -1) {
      break;
    }
    const next = source[lt + 1] ?? "";

    if (source.startsWith("<!--", lt)) {
      flushText(lt);
      const close = source.indexOf("-->", lt + 4);
      index = close === -1 ? source.length : close + 3;
      textStart = index;
      continue;
    }

    if (next === "!" || next === "?") {
      flushText(lt);
      const close = source.indexOf(">", lt + 2);
      index = close === -1 ? source.length : close + 1;
      if (/^<!doctype/i.test(source.slice(lt, lt + 9))) {
        doctypeEnd = index;
      }
      textStart = index;
      continue;
    }

    const isEnd = next === "/";
    const nameStart = isEnd ? lt + 2 : lt + 1;
    if (!/[A-Za-z]/.test(source[nameStart] ?? "")) {
      // A literal "<" in text.
      index = lt + 1;
      continue;
    }

    flushText(lt);

    let nameEnd = nameStart;
    while (nameEnd < source.length && !/[\s/>]/.test(source[nameEnd])) {
      nameEnd += 1;
    }
    const name = source.slice(nameStart, nameEnd).toLowerCase();

    // Find the end of the tag, respecting quoted attribute values.
    let cursor = nameEnd;
    let quote: string | null = null;
    while (cursor < source.length) {
      const char = source[cursor];
      if (quote) {
        if (char === quote) {
          quote = null;
        }
      } else if (char === '"' || char === "'") {
        quote = char;
      } else if (char === ">") {
        break;
      }
      cursor += 1;
    }
    const tagEnd = Math.min(cursor, source.length - 1);

    if (isEnd) {
      for (let depth = stack.length - 1; depth >= 0; depth -= 1) {
        if (stack[depth].name === name) {
          popTo(depth);
          break;
        }
      }
      index = tagEnd + 1;
      textStart = index;
      continue;
    }

    // Mirror the parser's implied end tags for the common cases (<li>, <td>, <p>…).
    const top = stack[stack.length - 1];
    if (top && ((SELF_SIBLING_CLOSE.has(name) && top.name === name) || (top.name === "p" && CLOSES_P.has(name)))) {
      popTo(stack.length - 1);
    }
    if (name === "body") {
      const headDepth = stack.findIndex((open) => open.name === "head");
      if (headDepth !== -1) popTo(headDepth);
    }

    const currentTag = tagIndex;
    tagIndex += 1;
    const selfClosing = source[tagEnd - 1] === "/";
    tagCloseOffset.set(currentTag, selfClosing ? tagEnd - 1 : tagEnd);

    if (name === "html" && htmlOpenEnd === -1) {
      htmlOpenEnd = tagEnd + 1;
    }
    if (name === "head" && headInsertOffset === -1) {
      headInsertOffset = tagEnd + 1;
    }

    index = tagEnd + 1;

    if (RAW_TEXT_ELEMENTS.has(name)) {
      const closePattern = new RegExp(`</${name}[\\s>/]`, "ig");
      closePattern.lastIndex = index;
      const close = closePattern.exec(source);
      const tagSource = source.slice(lt, tagEnd + 1);
      const scriptType = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(tagSource)?.[1]?.toLowerCase() ?? "";
      let context: RawTextRange["context"] = "blocked";
      if (name === "script") {
        if (!scriptType || /javascript|ecmascript|^module$/.test(scriptType)) context = "js";
        else if (/json/.test(scriptType)) context = "json";
      }
      rawRanges.push({ start: index, end: close ? close.index : source.length, context });
      // Its text shows up in textContent but is not prose we track.
      for (const open of stack) {
        open.unsafe = true;
      }
      if (!close) {
        index = source.length;
      } else {
        const closeEnd = source.indexOf(">", close.index);
        index = closeEnd === -1 ? source.length : closeEnd + 1;
      }
      textStart = index;
      continue;
    }

    if (!VOID_ELEMENTS.has(name) && !selfClosing) {
      const parentProse = stack.length === 0 ? true : stack[stack.length - 1].prose;
      stack.push({
        name,
        tag: currentTag,
        prose: parentProse && !NON_PROSE_ELEMENTS.has(name),
        runIds: [],
        hasDirectText: false,
        unsafe: false
      });
    }
    textStart = index;
  }
  flushText(source.length);
  popTo(0);

  const tags = new Map<number, HtmlTaggedElement>();
  const markerOffsets = new Map<number, number>();
  for (const element of closed) {
    if (!element.hasDirectText || !element.prose) {
      continue;
    }
    const offset = tagCloseOffset.get(element.tag);
    if (offset === undefined) {
      continue;
    }
    tags.set(element.tag, { runIds: element.runIds, unsafe: element.unsafe });
    markerOffsets.set(element.tag, offset);
    for (const id of element.runIds) {
      segments[id].tags.push(element.tag);
    }
  }

  if (headInsertOffset === -1) {
    headInsertOffset = htmlOpenEnd === -1 ? doctypeEnd : htmlOpenEnd;
  }

  return { segments, tags, markerOffsets, headInsertOffset, rawRanges };
};

const createToken = (): string => {
  const bytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
};

const serializeForScript = (value: unknown): string =>
  JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");

export const buildRuntimeScript = (config: HtmlEditRuntimeConfig): string =>
  `<script data-mde-runtime>(${htmlEditRuntime.toString()})(${serializeForScript(config)});</script>`;

export const prepareHtmlDocument = (
  source: string,
  options: { decode?: EntityDecoder; token?: string } = {}
): PreparedHtmlDocument => {
  const decode = options.decode ?? domEntityDecoder;
  const token = options.token ?? createToken();
  const { segments, tags, markerOffsets, headInsertOffset, rawRanges } = scanHtml(source, decode);

  const texts: Record<string, string> = {};
  for (const [tag, element] of tags) {
    if (!element.unsafe) {
      texts[tag] = element.runIds.map((id) => segments[id].text).join("");
    }
  }
  const config: HtmlEditRuntimeConfig = { token, marker: HTML_EDIT_MARKER, texts };

  const insertions: Array<{ offset: number; text: string; order: number }> = [];
  for (const [tag, offset] of markerOffsets) {
    insertions.push({ offset, text: ` ${HTML_EDIT_MARKER}="${tag}"`, order: 1 });
  }
  insertions.push({ offset: headInsertOffset, text: buildRuntimeScript(config), order: 0 });
  insertions.sort((a, b) => a.offset - b.offset || a.order - b.order);

  let instrumented = "";
  let cursor = 0;
  for (const insertion of insertions) {
    instrumented += source.slice(cursor, insertion.offset) + insertion.text;
    cursor = insertion.offset;
  }
  instrumented += source.slice(cursor);

  return {
    source,
    segments,
    tags,
    instrumented,
    token,
    asciiOnly: !/<meta[^>]+charset\s*=\s*["']?\s*utf-?8/i.test(source),
    rawRanges
  };
};

const encodeText = (text: string, asciiOnly: boolean, crlf: boolean): string => {
  let encoded = text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\u00a0/g, "&nbsp;");
  if (asciiOnly) {
    encoded = encoded.replace(/[^\x00-\x7f]/gu, (char) => `&#x${(char.codePointAt(0) ?? 0).toString(16)};`);
  }
  if (crlf) {
    encoded = encoded.replace(/\r?\n/g, "\r\n");
  }
  return encoded;
};

/**
 * Produces the raw replacement for one segment, touching only the units that
 * changed so entities and spacing around the edit keep their original form.
 */
export const encodeSegmentEdit = (
  segment: HtmlTextSegment,
  nextText: string,
  asciiOnly: boolean
): string => {
  const { units } = segment;
  let prefixUnits = 0;
  let prefixLength = 0;
  while (prefixUnits < units.length) {
    const unitText = units[prefixUnits].text;
    if (!nextText.startsWith(unitText, prefixLength)) {
      break;
    }
    prefixLength += unitText.length;
    prefixUnits += 1;
  }

  let suffixUnits = 0;
  let suffixLength = 0;
  while (suffixUnits < units.length - prefixUnits) {
    const unitText = units[units.length - 1 - suffixUnits].text;
    const end = nextText.length - suffixLength;
    if (end - unitText.length < prefixLength || !nextText.endsWith(unitText, end)) {
      break;
    }
    suffixLength += unitText.length;
    suffixUnits += 1;
  }

  const head = units.slice(0, prefixUnits).map((unit) => unit.raw).join("");
  const tail = units.slice(units.length - suffixUnits).map((unit) => unit.raw).join("");
  const middle = nextText.slice(prefixLength, nextText.length - suffixLength);
  return head + encodeText(middle, asciiOnly, segment.crlf) + tail;
};

const escapeForContext = (text: string, context: HtmlLiteralContext, asciiOnly: boolean): string => {
  if (context === "html") {
    return encodeText(text, asciiOnly, false).replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  let escaped = text.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r?\n/g, "\\n");
  if (context === "js") {
    escaped = escaped.replace(/'/g, "\\'").replace(/`/g, "\\`").replace(/\$\{/g, "\\${");
  }
  escaped = escaped.replace(/<\//g, "<\\/").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  if (asciiOnly) {
    escaped = escaped.replace(/[^\x00-\x7f]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`);
  }
  return escaped;
};

const encodeLiteralEdit = (segment: HtmlTextSegment, nextText: string, asciiOnly: boolean): string => {
  const lead = segment.lead ?? "";
  const trail = segment.trail ?? "";
  let core = nextText;
  if (core.startsWith(lead) && core.endsWith(trail) && core.length >= lead.length + trail.length) {
    core = core.slice(lead.length, core.length - trail.length);
  } else {
    core = core.trim();
  }
  return escapeForContext(core, segment.kind as HtmlLiteralContext, asciiOnly);
};

export type HtmlLiteralResolution =
  | { ok: true; segment: HtmlTextSegment }
  | { ok: false; reason: "too-short" | "not-found" | "ambiguous" | "protected" };

const findAll = (haystack: string, needle: string): number[] => {
  const hits: number[] = [];
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + needle.length)) {
    hits.push(at);
    if (hits.length > 1) break;
  }
  return hits;
};

/**
 * Finds the one place in the source that produced text a script rendered at
 * runtime, so it can be edited like static text. Refuses when the text is
 * missing, appears more than once, or sits where an edit could break code.
 */
export const resolveHtmlLiteral = (
  prepared: PreparedHtmlDocument,
  domText: string
): HtmlLiteralResolution => {
  const core = domText.trim();
  if (core.replace(/[\s\u00a0]/g, "").length < 2) {
    return { ok: false, reason: "too-short" };
  }
  const lead = domText.slice(0, domText.indexOf(core));
  const trail = domText.slice(lead.length + core.length);

  const candidates = [...new Set([core, encodeText(core, false, false)])];
  const hits: Array<{ start: number; end: number }> = [];
  for (const candidate of candidates) {
    for (const start of findAll(prepared.source, candidate)) {
      hits.push({ start, end: start + candidate.length });
    }
  }
  if (hits.length === 0) {
    return { ok: false, reason: "not-found" };
  }
  if (hits.length > 1) {
    return { ok: false, reason: "ambiguous" };
  }
  const [hit] = hits;
  const overlaps = prepared.segments.some((segment) => segment.start < hit.end && hit.start < segment.end);
  const range = prepared.rawRanges.find((entry) => entry.start <= hit.start && hit.end <= entry.end);
  if (overlaps || range?.context === "blocked") {
    return { ok: false, reason: "protected" };
  }
  const kind: HtmlLiteralContext = range ? (range.context as HtmlLiteralContext) : "html";
  if (!range) {
    // Outside raw text the hit must not sit inside a tag (an attribute is fine, a tag name is not).
    const before = prepared.source.lastIndexOf("<", hit.start);
    const closed = prepared.source.lastIndexOf(">", hit.start);
    if (before > closed && !/=\s*["']?[^"'<>]*$/.test(prepared.source.slice(before, hit.start))) {
      return { ok: false, reason: "protected" };
    }
  }
  const raw = prepared.source.slice(hit.start, hit.end);
  const segment: HtmlTextSegment = {
    id: prepared.segments.length,
    start: hit.start,
    end: hit.end,
    text: domText,
    tags: [],
    units: [{ raw, text: core }],
    crlf: false,
    kind,
    lead,
    trail
  };
  prepared.segments.push(segment);
  return { ok: true, segment };
};

/** Splices the edited text runs into the original source. Unedited bytes are preserved. */
export const applyHtmlEdits = (prepared: PreparedHtmlDocument, edits: HtmlEdits): string => {
  if (edits.size === 0) {
    return prepared.source;
  }
  const ordered = [...edits.entries()]
    .map(([id, text]) => ({ segment: prepared.segments[id], text }))
    .filter((entry) => entry.segment && entry.segment.text !== entry.text)
    .sort((a, b) => a.segment.start - b.segment.start);

  let output = "";
  let cursor = 0;
  for (const { segment, text } of ordered) {
    output += prepared.source.slice(cursor, segment.start);
    output +=
      segment.kind === "markup"
        ? encodeSegmentEdit(segment, text, prepared.asciiOnly)
        : encodeLiteralEdit(segment, text, prepared.asciiOnly);
    cursor = segment.end;
  }
  return output + prepared.source.slice(cursor);
};

export interface HtmlTextChange {
  id: number;
  before: string;
  after: string;
}

export type HtmlEditResult =
  | { ok: true; changes: HtmlTextChange[]; texts: Record<string, string> }
  | { ok: false; reason: "unknown" | "unsafe" | "out-of-date" };

/**
 * Tracks the user's edits against a prepared document. The page reports a
 * block's text before and after an edit; the session finds which source runs
 * the changed characters belong to, however scripts have since split or
 * wrapped the DOM nodes.
 */
export class HtmlEditSession {
  private readonly current = new Map<number, string>();
  private readonly literalByText = new Map<string, number>();

  constructor(readonly prepared: PreparedHtmlDocument) {}

  /** Runs whose text differs from the original file, with their new text. */
  get edits(): ReadonlyMap<number, string> {
    return this.current;
  }

  runText(id: number): string {
    return this.current.get(id) ?? this.prepared.segments[id]?.text ?? "";
  }

  tagText(tag: number): string | null {
    const element = this.prepared.tags.get(tag);
    if (!element || element.unsafe) return null;
    return element.runIds.map((id) => this.runText(id)).join("");
  }

  /** Applies "block text went from oldText to newText" to the runs of a tagged element. */
  editTag(tag: number, oldText: string, newText: string): HtmlEditResult {
    const element = this.prepared.tags.get(tag);
    if (!element) return { ok: false, reason: "unknown" };
    if (element.unsafe) return { ok: false, reason: "unsafe" };
    if (this.tagText(tag) !== oldText) return { ok: false, reason: "out-of-date" };

    let prefix = 0;
    const maxPrefix = Math.min(oldText.length, newText.length);
    while (prefix < maxPrefix && oldText[prefix] === newText[prefix]) prefix += 1;
    let suffix = 0;
    while (
      suffix < oldText.length - prefix &&
      suffix < newText.length - prefix &&
      oldText[oldText.length - 1 - suffix] === newText[newText.length - 1 - suffix]
    ) {
      suffix += 1;
    }
    const removedEnd = oldText.length - suffix;
    const removed = oldText.slice(prefix, removedEnd);
    let inserted = newText.slice(prefix, newText.length - suffix);
    if (!removed.includes(" ")) inserted = inserted.replace(/ /g, " ");
    if (removed === "" && inserted === "") return { ok: true, changes: [], texts: {} };

    // Lay the runs end to end and find the ones the edit touches.
    const spans: Array<{ id: number; from: number; to: number }> = [];
    let offset = 0;
    for (const id of element.runIds) {
      const length = this.runText(id).length;
      spans.push({ id, from: offset, to: offset + length });
      offset += length;
    }
    let touched: typeof spans;
    if (removed === "") {
      // Pure insertion: inside a run, or at the end of the run before the caret.
      const inside = spans.find((span) => span.from < prefix && prefix < span.to);
      const before = [...spans].reverse().find((span) => span.to === prefix && span.to > span.from);
      const after = spans.find((span) => span.from === prefix && span.to > span.from);
      const chosen = inside ?? before ?? after ?? spans[spans.length - 1];
      touched = chosen ? [chosen] : [];
    } else {
      touched = spans.filter((span) => span.from < removedEnd && prefix < span.to);
    }
    if (touched.length === 0) return { ok: false, reason: "unknown" };

    const changes: HtmlTextChange[] = touched.map((span, position) => {
      const text = this.runText(span.id);
      const head = position === 0 ? text.slice(0, Math.max(0, prefix - span.from)) : "";
      const tail = position === touched.length - 1 ? text.slice(Math.max(0, removedEnd - span.from)) : "";
      return { id: span.id, before: text, after: head + (position === 0 ? inserted : "") + tail };
    });
    return { ok: true, changes, texts: this.apply(changes) };
  }

  /** Makes script-rendered text editable when it matches exactly one literal in the source. */
  resolveLiteral(domText: string): HtmlLiteralResolution {
    const known = this.literalByText.get(domText);
    if (known !== undefined) {
      return { ok: true, segment: this.prepared.segments[known] };
    }
    const result = resolveHtmlLiteral(this.prepared, domText);
    if (result.ok) this.literalByText.set(domText, result.segment.id);
    return result;
  }

  editLiteral(id: number, oldText: string, newText: string): HtmlEditResult {
    const segment = this.prepared.segments[id];
    if (!segment || segment.kind === "markup") return { ok: false, reason: "unknown" };
    if (this.runText(id) !== oldText) return { ok: false, reason: "out-of-date" };
    const changes = [{ id, before: oldText, after: newText }];
    return { ok: true, changes, texts: this.apply(changes) };
  }

  /** Reverts a list of changes (most recent first is the caller's job). */
  revert(changes: HtmlTextChange[]): Record<string, string> {
    return this.apply(changes.map((change) => ({ id: change.id, before: change.after, after: change.before })));
  }

  private apply(changes: HtmlTextChange[]): Record<string, string> {
    const affected = new Set<number>();
    for (const change of changes) {
      const segment = this.prepared.segments[change.id];
      if (change.after === segment.text) this.current.delete(change.id);
      else this.current.set(change.id, change.after);
      if (segment.kind !== "markup") {
        this.literalByText.delete(change.before);
        this.literalByText.set(change.after, change.id);
      }
      for (const tag of segment.tags) affected.add(tag);
    }
    const texts: Record<string, string> = {};
    for (const tag of affected) {
      const text = this.tagText(tag);
      if (text !== null) texts[tag] = text;
    }
    return texts;
  }
}

// Turns books, documents, pasted text and fetched web pages into one shape:
// { kind, title, author, source, chapters: [{ title, html }] }.
// Every chapter's HTML is sanitized here, once, before it is stored or shown.
import { openZip } from "./zip.js";

const CHAPTER_WORDS = 4000;
const HEADINGS = "h1, h2, h3";
const SAFE_LINK = /^(?:https?:|mailto:)/iu;

const core = () => globalThis.MdReaderCore;
const words = (text) => core().tokenize(text).length;

/** Sanitized, image-free reading markup. Unsafe links become plain text. */
export function cleanHtml(html) {
  const fragment = globalThis.DOMPurify.sanitize(html, {
    RETURN_DOM_FRAGMENT: true,
    FORBID_TAGS: ["img", "picture", "svg", "image", "video", "audio", "iframe", "object", "embed", "style", "form", "input", "button", "select", "textarea", "nav"],
    FORBID_ATTR: ["style", "class", "id", "width", "height", "align"]
  });
  fragment.querySelectorAll("a").forEach((link) => {
    const href = link.getAttribute("href") || "";
    if (SAFE_LINK.test(href)) {
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    } else {
      link.replaceWith(...link.childNodes);
    }
  });
  paragraphize(fragment);
  const holder = document.createElement("div");
  holder.append(fragment);
  return holder.innerHTML;
}

const INLINE = new Set([
  "A", "ABBR", "B", "BDI", "BDO", "BIG", "BR", "CITE", "CODE", "DATA", "DEL", "DFN", "EM", "FONT", "I", "INS", "KBD",
  "MARK", "Q", "S", "SAMP", "SMALL", "SPAN", "STRIKE", "STRONG", "SUB", "SUP", "TIME", "TT", "U", "VAR", "WBR"
]);
const CONTAINERS = new Set(["DIV", "SECTION", "ARTICLE", "MAIN", "HEADER", "FOOTER", "ASIDE", "CENTER", "FIGURE", "BODY"]);
const isInline = (node) => node.nodeType === 3 || (node.nodeType === 1 && INLINE.has(node.nodeName));

/**
 * Wraps loose text in <p>, so every sentence belongs to a paragraph. Pages such
 * as paulgraham.com separate paragraphs with <br><br> instead of <p>.
 */
export function paragraphize(container) {
  const doc = container.ownerDocument || document;
  let run = [];
  const flush = (before) => {
    // Split the run where two or more <br> follow each other.
    const segments = [[]];
    let breaks = [];
    for (const node of run) {
      if (node.nodeName === "BR") {
        breaks.push(node);
        continue;
      }
      if (node.nodeType === 3 && !node.nodeValue.trim() && breaks.length) {
        breaks.push(node);
        continue;
      }
      const brCount = breaks.filter((item) => item.nodeName === "BR").length;
      if (brCount >= 2) {
        breaks.forEach((item) => item.remove());
        segments.push([]);
      } else {
        segments[segments.length - 1].push(...breaks);
      }
      breaks = [];
      segments[segments.length - 1].push(node);
    }
    breaks.forEach((item) => item.remove());
    for (const segment of segments) {
      if (!segment.some((node) => (node.textContent || "").trim())) {
        segment.forEach((node) => node.remove());
        continue;
      }
      const paragraph = doc.createElement("p");
      container.insertBefore(paragraph, before);
      paragraph.append(...segment);
    }
    run = [];
  };
  for (const node of [...container.childNodes]) {
    if (isInline(node)) {
      run.push(node);
      continue;
    }
    if (run.length) flush(node);
    if (node.nodeType === 1 && CONTAINERS.has(node.nodeName)) paragraphize(node);
  }
  if (run.length) flush(null);
}

const escapeHtml = (text) =>
  text.replace(/[&<>"']/gu, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

/** Splits long markup into chapters of about CHAPTER_WORDS words, at block edges. */
export function chapterize(html, fallbackTitle = "Parte") {
  const holder = document.createElement("div");
  holder.innerHTML = html;
  const chapters = [];
  let current = [];
  let count = 0;
  const flush = () => {
    if (!current.length) return;
    const box = document.createElement("div");
    box.append(...current);
    if (box.textContent.trim()) {
      const heading = box.querySelector(HEADINGS)?.textContent.replace(/\s+/gu, " ").trim();
      chapters.push({ title: heading || `${fallbackTitle} ${chapters.length + 1}`, html: box.innerHTML });
    }
    current = [];
    count = 0;
  };
  for (const node of [...holder.childNodes]) {
    const isHeading = node.nodeType === 1 && /^H[12]$/u.test(node.nodeName);
    if (isHeading && count > 400) flush();
    current.push(node);
    count += words(node.textContent || "");
    if (count >= CHAPTER_WORDS) flush();
  }
  flush();
  return chapters.length ? chapters : [{ title: fallbackTitle, html: "" }];
}

/** Plain text: blank lines separate paragraphs; without them, every line is one. */
export function textToHtml(text) {
  const normalized = String(text).replace(/\r\n?/gu, "\n").trim();
  const paragraphs = /\n\s*\n/u.test(normalized)
    ? normalized.split(/\n\s*\n+/u).map((block) => block.replace(/\s*\n\s*/gu, " "))
    : normalized.split(/\n+/u);
  return paragraphs
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`)
    .join("\n");
}

const firstLine = (text, limit = 80) => {
  const line = String(text).trim().split(/\n/u)[0] || "";
  return line.length > limit ? `${line.slice(0, limit - 1)}…` : line;
};

export function fromText(text, { title, source = "Texto pegado" } = {}) {
  return {
    kind: "text",
    title: title || firstLine(text) || "Texto",
    author: "",
    source,
    chapters: chapterize(textToHtml(text))
  };
}

export function fromMarkdown(markdown, { title, source = "Markdown" } = {}) {
  const html = cleanHtml(globalThis.marked.parse(String(markdown), { gfm: true }));
  const holder = document.createElement("div");
  holder.innerHTML = html;
  const heading = holder.querySelector("h1")?.textContent.trim();
  return { kind: "markdown", title: heading || title || "Documento", author: "", source, chapters: chapterize(html, "Sección") };
}

// ---------- EPUB ----------

const parseXml = (text) => new DOMParser().parseFromString(text, "application/xml");
const byLocalName = (root, name) => Array.from(root.getElementsByTagNameNS("*", name));

const resolvePath = (base, href) => {
  const clean = decodeURIComponent(href.split("#")[0]);
  const parts = (base ? `${base}/${clean}` : clean).split("/");
  const out = [];
  for (const part of parts) {
    if (part === "..") out.pop();
    else if (part && part !== ".") out.push(part);
  }
  return out.join("/");
};

const parseChapter = (text) => {
  let doc = new DOMParser().parseFromString(text, "application/xhtml+xml");
  if (doc.getElementsByTagName("parsererror").length || !doc.body) {
    doc = new DOMParser().parseFromString(text, "text/html");
  }
  return doc.body ? doc.body.innerHTML : "";
};

export async function fromEpub(buffer, fileName = "Libro") {
  const zip = await openZip(buffer);
  const container = await zip.readText("META-INF/container.xml");
  const opfPath = container ? byLocalName(parseXml(container), "rootfile")[0]?.getAttribute("full-path") : null;
  if (!opfPath || !zip.has(opfPath)) throw new Error("No encuentro el índice del EPUB.");
  const opf = parseXml(await zip.readText(opfPath));
  const base = opfPath.includes("/") ? opfPath.slice(0, opfPath.lastIndexOf("/")) : "";

  const title = byLocalName(opf, "title")[0]?.textContent.trim() || fileName.replace(/\.epub$/iu, "");
  const author = byLocalName(opf, "creator").map((node) => node.textContent.trim()).filter(Boolean).join(", ");
  const manifest = new Map(
    byLocalName(opf, "item").map((item) => [item.getAttribute("id"), { href: item.getAttribute("href") || "", type: item.getAttribute("media-type") || "" }])
  );

  const chapters = [];
  for (const ref of byLocalName(opf, "itemref")) {
    const item = manifest.get(ref.getAttribute("idref"));
    if (!item || !/html|xml/iu.test(item.type)) continue;
    const text = await zip.readText(resolvePath(base, item.href));
    if (!text) continue;
    const html = cleanHtml(parseChapter(text));
    const holder = document.createElement("div");
    holder.innerHTML = html;
    if (!holder.textContent.trim()) continue;
    const heading = holder.querySelector("h1, h2, h3, h4")?.textContent.replace(/\s+/gu, " ").trim();
    // Very long spine items (some EPUBs put the whole book in one file) are split.
    const parts = words(holder.textContent) > CHAPTER_WORDS * 2 ? chapterize(html, heading || "Parte") : [{ title: heading, html }];
    for (const part of parts) chapters.push({ title: part.title || `Capítulo ${chapters.length + 1}`, html: part.html });
  }
  if (!chapters.length) throw new Error("Este EPUB no tiene texto que se pueda leer (¿tiene DRM?).");
  return { kind: "epub", title, author, source: fileName, chapters };
}

// ---------- PDF ----------

let pdfjs = null;
const loadPdfJs = async () => {
  if (!pdfjs) {
    // Loaded only when a PDF is opened; built next to this file by the build script.
    const vendor = (name) => new URL(`./vendor/${name}`, import.meta.url).href;
    const compat = await import(/* @vite-ignore */ vendor("pdf-compat.js"));
    compat.installPdfRuntimeCompatibility();
    pdfjs = await import(/* @vite-ignore */ vendor("pdf.min.mjs"));
    pdfjs.GlobalWorkerOptions.workerSrc = vendor("pdf.worker.min.mjs");
  }
  return pdfjs;
};

/** Groups a page's text items into paragraphs using the vertical gaps between lines. */
export function pageParagraphs(items) {
  const lines = [];
  let line = null;
  for (const item of items) {
    if (typeof item.str !== "string") continue;
    const y = item.transform ? item.transform[5] : 0;
    const height = item.height || (item.transform ? Math.abs(item.transform[3]) : 0) || 10;
    if (!line) line = { text: "", y, height };
    line.text += item.str;
    if (item.hasEOL) {
      lines.push(line);
      line = null;
    }
  }
  if (line) lines.push(line);
  const textLines = lines.filter((entry) => entry.text.trim());
  const gaps = [];
  for (let index = 1; index < textLines.length; index += 1) {
    const gap = Math.abs(textLines[index - 1].y - textLines[index].y);
    if (gap > 0) gaps.push(gap);
  }
  gaps.sort((a, b) => a - b);
  const typical = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 0;

  const paragraphs = [];
  let current = "";
  textLines.forEach((entry, index) => {
    const text = entry.text.replace(/\s+/gu, " ").trim();
    const gap = index ? Math.abs(textLines[index - 1].y - entry.y) : 0;
    if (current && typical && gap > typical * 1.45) {
      paragraphs.push(current);
      current = "";
    }
    if (!current) current = text;
    else if (/[\p{L}]-$/u.test(current)) current = current.slice(0, -1) + text;
    else current += ` ${text}`;
  });
  if (current) paragraphs.push(current);
  return paragraphs;
}

export async function fromPdf(buffer, fileName = "Documento.pdf", onProgress) {
  const lib = await loadPdfJs();
  const task = lib.getDocument({ data: new Uint8Array(buffer), isEvalSupported: false });
  const pages = [];
  let meta;
  try {
    const pdf = await task.promise;
    meta = await pdf.getMetadata().catch(() => null);
    for (let number = 1; number <= pdf.numPages; number += 1) {
      const page = await pdf.getPage(number);
      const content = await page.getTextContent();
      pages.push(pageParagraphs(content.items));
      page.cleanup();
      onProgress?.(number, pdf.numPages);
    }
  } finally {
    await task.destroy();
  }
  if (!pages.some((page) => page.length)) {
    throw new Error("Este PDF no tiene texto seleccionable (parece escaneado).");
  }
  const PAGES_PER_CHAPTER = 10;
  const chapters = [];
  for (let start = 0; start < pages.length; start += PAGES_PER_CHAPTER) {
    const slice = pages.slice(start, start + PAGES_PER_CHAPTER);
    const html = slice
      .flat()
      .map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`)
      .join("\n");
    if (!html) continue;
    const last = Math.min(start + PAGES_PER_CHAPTER, pages.length);
    chapters.push({ title: `Páginas ${start + 1}–${last}`, html });
  }
  const title = meta?.info?.Title?.trim() || fileName.replace(/\.pdf$/iu, "");
  return { kind: "pdf", title, author: meta?.info?.Author?.trim() || "", source: fileName, chapters };
}

// ---------- Web pages ----------

/** Reading view of a fetched page: { url, contentType, body } from /api/fetch. */
export function fromWebPage({ url, contentType = "", body = "" }) {
  const address = new URL(url);
  if (/markdown/iu.test(contentType) || /\.(?:md|markdown)$/iu.test(address.pathname)) {
    return { ...fromMarkdown(body, { source: url }), kind: "article" };
  }
  if (/^text\/plain/iu.test(contentType)) {
    return { ...fromText(body, { source: url }), kind: "article" };
  }
  const doc = new DOMParser().parseFromString(body, "text/html");
  const baseElement = doc.createElement("base");
  baseElement.href = url;
  doc.head.prepend(baseElement);
  const data = globalThis.MdReaderReader.extract(doc, address.hostname);
  const html = cleanHtml(data.article.innerHTML);
  if (words(data.article.textContent || "") < 30) {
    throw new Error("No he encontrado un artículo en esa página. Puede que necesite iniciar sesión: copia el texto y pégalo.");
  }
  return {
    kind: "article",
    title: data.title || address.hostname,
    author: [data.author, data.site].filter(Boolean).join(" · "),
    source: url,
    chapters: [{ title: data.title || "Artículo", html }]
  };
}

export async function fromFile(file, onProgress) {
  const name = file.name || "Archivo";
  const lower = name.toLowerCase();
  const binary = /\.(epub|pdf)$/u.test(lower) || file.type === "application/pdf";
  const limit = binary ? 64 : 6;
  if (file.size > limit * 1024 * 1024) throw new Error(`El archivo supera el límite de ${limit} MiB.`);
  if (file.size === 0) throw new Error("El archivo está vacío.");
  if (lower.endsWith(".epub")) return fromEpub(await file.arrayBuffer(), name);
  if (lower.endsWith(".pdf") || file.type === "application/pdf") return fromPdf(await file.arrayBuffer(), name, onProgress);
  const text = await file.text();
  if (/\.(?:md|markdown)$/u.test(lower)) return fromMarkdown(text, { title: name, source: name });
  if (/\.html?$/u.test(lower)) {
    return { ...fromWebPage({ url: "https://archivo.local/" + encodeURIComponent(name), contentType: "text/html", body: text }), kind: "document", source: name };
  }
  return fromText(text, { title: name.replace(/\.[^.]+$/u, ""), source: name });
}

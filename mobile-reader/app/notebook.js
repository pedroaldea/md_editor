import { singleWord } from "./dictionary.js";
import * as library from "./library.js";

const $ = selector => document.querySelector(selector);
const content = $("#content");
const notebook = $("#notebook");
const editor = $("#annotation");
const action = $("#mark-selection");
const actions = $("#selection-actions");
const define = $("#define-selection");
const status = $("#notebook-status");
const colors = ["gold", "mint", "iris"];
const format = "md-reader-notebook-1";
const limit = 16 * 1024 * 1024;
const invalid = "Copia de subrayados no válida. No se ha importado nada.";

// Only plain data, never HTML, book content or rendering instructions.
export function checkedClip(value) {
  const { id, book, title, section, chapter, offset, quote, note, color, created } = value || {};
  if (typeof id !== "string" || !/^clip:[a-f0-9-]{36}$/u.test(id) ||
      ![book, title, section, quote, note].every(text => typeof text === "string") ||
      !book || !quote.trim() || quote.length > 4000 || note.length > 2000 ||
      ![chapter, offset, created].every(n => Number.isSafeInteger(n) && n >= 0) ||
      !colors.includes(color)) throw Error(invalid);
  return { id, book, title, section, chapter, offset, quote, note, color, created };
}

// Text offsets are unaffected by line wrapping, columns or Bionic's spans.
// Do not guess if the book has changed and the quotation occurs twice.
function locate(text, clip) {
  if (text.startsWith(clip.quote, clip.offset)) return clip.offset;
  const start = text.indexOf(clip.quote);
  return start !== -1 && text.indexOf(clip.quote, start + 1) === -1 ? start : -1;
}

function rangesFor(clips) {
  const text = content.textContent;
  const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
  const nodes = [];
  let length = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    nodes.push({ node, start: length });
    length += node.length;
  }
  const ranges = new Map();
  for (const clip of clips) {
    const start = locate(text, clip);
    if (start < 0) continue;
    const end = start + clip.quote.length;
    const first = nodes.find(n => n.start + n.node.length > start);
    const last = nodes.find(n => n.start + n.node.length >= end);
    const range = new Range();
    range.setStart(first.node, start - first.start);
    range.setEnd(last.node, end - last.start);
    ranges.set(clip.id, range);
  }
  return ranges;
}

function download(name, data, type) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([data], { type }));
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

function markdown(entries) {
  const escape = text => text.replace(/[\\`*_{}[\]()<>#+.!|~-]/gu, "\\$&");
  const heading = text => escape(text.replace(/\s+/gu, " "));
  return "# Mis subrayados\n\n" + entries.map(clip => [
    `## ${heading(clip.title)} · ${heading(clip.section)}`,
    "> " + escape(clip.quote).replace(/\r?\n/gu, "\n> "),
    clip.note && escape(clip.note)
  ].filter(Boolean).join("\n\n")).join("\n\n---\n\n");
}

export function setupNotebook(reading, jump, openDictionary) {
  let selection;
  let draft;
  let entries = [];
  let generation = 0;
  let parts = [];
  let visible = [];
  let page = 0;
  notebook.addEventListener("close", () => {
    entries = [];
    parts = [];
    visible = [];
    page = 0;
    $("#clips").replaceChildren();
  });

  async function paint() {
    const version = ++generation;
    for (const color of colors) CSS.highlights?.delete(color);
    actions.hidden = true;
    const book = reading();
    if (!book || !CSS.highlights || !globalThis.Highlight) return;
    const local = await library.clips(book.item.id, book.chapter);
    if (version !== generation) return;
    if (!local.length) return;
    const ranges = rangesFor(local);
    for (const color of colors) {
      const highlight = new Highlight();
      for (const clip of local) {
        if (clip.color === color && ranges.has(clip.id)) highlight.add(ranges.get(clip.id));
      }
      CSS.highlights.set(color, highlight);
    }
  }

  document.addEventListener("selectionchange", () => {
    const selected = getSelection();
    const available = reading() && !reading().quick && !$("dialog[open]") && selected?.rangeCount &&
      !selected.isCollapsed && content.contains(selected.anchorNode) && content.contains(selected.focusNode);
    actions.hidden = !available;
    selection = available ? selected.getRangeAt(0).cloneRange() : null;
    if (available) define.hidden = !singleWord(selection.toString());
  });
  actions.addEventListener("mousedown", event => event.preventDefault());
  // Native selection handles can collapse before the synthetic click on iOS.
  actions.addEventListener("touchend", event => {
    if (!selection || event.touches.length || !event.target.matches("button")) return;
    event.preventDefault();
    event.target.click();
  }, { passive: false });
  define.addEventListener("click", () => {
    const word = selection && singleWord(selection.toString());
    if (!word) return;
    getSelection().removeAllRanges();
    openDictionary(word);
  });
  action.addEventListener("click", () => {
    if (!selection || !reading()) return;
    const { item, chapter } = reading();
    const prefix = document.createRange();
    prefix.selectNodeContents(content);
    prefix.setEnd(selection.startContainer, selection.startOffset);
    const quote = selection.toString();
    draft = { id: "clip:" + crypto.randomUUID(), book: item.id, title: item.title,
      section: item.chapters[chapter].title || "Lectura", chapter, offset: prefix.toString().length,
      quote, created: Date.now() };
    getSelection().removeAllRanges();
    edit(draft);
  });

  function edit(clip) {
    draft = clip;
    const { quote, note, color } = clip;
    $("#quote").textContent = quote.slice(0, 4000);
    $("#annotation-text").value = note || "";
    if (colors.includes(color)) $(`input[name=ink][value="${color}"]`).checked = true;
    $("#annotation-save").disabled = !quote.trim() || quote.length > 4000;
    $("#annotation-status").textContent = $("#annotation-save").disabled ? "Selecciona entre 1 y 4000 caracteres." : "";
    editor.showModal();
  }

  function pending() {
    if (!editor.open || !draft?.quote.trim() || draft.quote.length > 4000) return null;
    return { ...draft, note: $("#annotation-text").value, color: $("input[name=ink]:checked").value };
  }

  async function resume(value) {
    const clip = checkedClip(value);
    const book = reading();
    if (clip.book !== book?.item.id || clip.chapter !== book.chapter) return;
    // A save in flight during reload may already have committed.
    const saved = await library.clips(clip.book, clip.chapter);
    if (reading() === book && !saved.some(entry => entry.id === clip.id)) edit(clip);
  }

  $("#annotation-save").addEventListener("click", async () => {
    $("#annotation-save").disabled = true;
    try {
      const color = $("input[name=ink]:checked").value;
      await library.addClip(checkedClip({ ...draft, note: $("#annotation-text").value.trim(), color }));
      editor.close();
      await paint();
    } catch {
      $("#annotation-save").disabled = false;
      $("#annotation-status").textContent = "No se ha podido guardar. Comprueba el espacio disponible.";
    }
  });

  async function refresh() {
    const all = await library.clips();
    if (!notebook.open) return;
    entries = all.sort((a, b) => b.created - a.created);
    const book = reading()?.item;
    visible = book ? entries.filter(c => c.book === book.id) : entries;
    $("#notebook-title").textContent = book ? "En este libro" : "Mis subrayados";
    $("#clips-empty").hidden = visible.length > 0;
    $("#backup").disabled = $("#markdown").disabled = !entries.length;
    // Bound the size of each restore transaction. Offer separate downloads
    // instead of relying on iOS allowing several downloads from one tap.
    parts = [[]];
    let size = 0;
    let total = 0;
    const encoder = new TextEncoder();
    for (const entry of entries) {
      const bytes = encoder.encode(JSON.stringify(entry)).length + 1;
      if (size + bytes > limit - 128) {
        parts.push([]);
        size = 0;
      }
      parts.at(-1).push(entry);
      size += bytes;
      total += bytes;
    }
    const kb = Math.ceil((total + parts.length * 64) / 1024);
    $("#part-label").hidden = parts.length < 2;
    $("#part").replaceChildren(...parts.map((_, i) => new Option(`Parte ${i+1} de ${parts.length}`, String(i))));
    $("#clip-count").textContent = `Cuaderno completo · ${entries.length} ${entries.length === 1 ? "cita" : "citas"} · ≈${kb} kB en JSON`;
    renderPage(page);
  }

  $("#older-prev").onclick = () => renderPage(page - 1);
  $("#older-next").onclick = () => renderPage(page + 1);
  function renderPage(index) {
    const size = 40;
    const count = Math.max(1, Math.ceil(visible.length / size));
    page = Math.max(0, Math.min(count - 1, index));
    $("#clip-pages").hidden = count === 1;
    $("#older-prev").disabled = page === 0;
    $("#older-next").disabled = page === count - 1;
    $("#clip-page").textContent = `${page + 1} / ${count}`;
    const list = $("#clips");
    list.replaceChildren();
    notebook.scrollTop = 0;
    const book = reading()?.item;
    for (const clip of visible.slice(size * page, size * (page + 1))) {
      const li = document.createElement("li");
      li.className = clip.color;
      const title = document.createElement("small");
      title.textContent = [book ? "" : clip.title, clip.section].filter(Boolean).join(" · ");
      const quote = document.createElement("blockquote");
      quote.textContent = clip.quote;
      li.append(title, quote);
      if (clip.note) {
        const note = document.createElement("p");
        note.textContent = clip.note;
        li.append(note);
      }
      if (book) {
        const go = document.createElement("button");
        go.textContent = "Ir a la cita";
        go.onclick = () => {
          if (reading()?.item !== book || !book.chapters[clip.chapter]) {
            status.textContent = "No se encuentra el capítulo en esta edición.";
            return;
          }
          notebook.close();
          jump(clip.chapter, () => rangesFor([clip]).get(clip.id));
        };
        li.append(go);
      }
      const remove = document.createElement("button");
      remove.textContent = "Eliminar";
      remove.onclick = async () => {
        if (!confirm("¿Eliminar este subrayado y su nota?")) return;
        try {
          await library.removeClip(clip);
          await refresh();
          await paint();
        } catch { status.textContent = "Error al actualizar el cuaderno."; }
      };
      li.append(remove);
      list.append(li);
    }
  }

  for (const button of document.querySelectorAll("[data-notebook]")) {
    button.addEventListener("click", async () => {
      status.textContent = "";
      $("#backup").disabled = $("#markdown").disabled = true;
      notebook.showModal();
      notebook.scrollTop = 0;
      try { await refresh(); } catch { status.textContent = "No se ha podido leer el cuaderno."; }
    });
  }
  $("#markdown").onclick = () => download("Subrayados.md", markdown(entries), "text/markdown");
  $("#backup").onclick = () => {
    const index = Number($("#part").value);
    const data = JSON.stringify({ format, entries: parts[index] });
    const suffix = parts.length > 1 ? `-${index+1}-de-${parts.length}` : "";
    download("Cuaderno-" + new Date().toISOString().slice(0,10) + suffix + ".json", data, "application/json");
  };
  $("#restore-button").onclick = () => $("#restore").click();
  $("#restore").onchange = async event => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > limit) {
      status.textContent = "La copia supera 16 MB.";
      return;
    }
    let incoming;
    try {
      const parsed = JSON.parse(await file.text());
      if (parsed.format !== format || !Array.isArray(parsed.entries)) throw Error(invalid);
      incoming = parsed.entries.map(checkedClip);
    } catch {
      status.textContent = invalid;
      return;
    }
    try {
      const added = await library.mergeClips(incoming);
      status.textContent = `Subrayados añadidos · ${added}. Se conservan los anteriores.`;
      await refresh();
      await paint();
    } catch { status.textContent = "Error al restaurar. Comprueba el espacio disponible."; }
  };
  return { paint, pending, resume };
}

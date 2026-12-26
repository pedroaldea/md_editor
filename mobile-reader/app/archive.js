import { checkedStroke } from "./ink.js";
import * as library from "./library.js";
import { checkedClip } from "./notebook.js";
import { rasterType, cleanHtml } from "./sources.js";
import { flushStats } from "./stats.js";
import { goalsKey } from "./goals.js";

const MiB = 1024 * 1024;
const maxFile = 512 * MiB;
const maxRecord = 64 * MiB;
const format = "md-reader-1";
const invalid = "Copia incompleta o no válida.";
const tooLarge = "Se supera el límite de 512 MiB por copia o 64 MiB por registro.";
const historyKey = /^md-reader-(stats|finished)-(\d{4})-([1-9]|1[0-2])$/u;
const preferences = ["md-reader-settings", "md-reader-bionic", "md-reader-pace", goalsKey];
const integer = n => Number.isSafeInteger(n) && n >= 0;
const text = s => typeof s === "string";
const fraction = n => Number.isFinite(n) && n >= 0 && n <= 1;
function check(condition) {
  if (!condition) throw Error(invalid);
}

// A header, then one JSON record per volume followed by its raster files.
// Each record is length-prefixed (uint32 big-endian) and checksummed. Keep
// images binary and process only one book at a time, even on a large shelf.
const digest = bytes => crypto.subtle.digest("SHA-256", bytes);
const encode = data => new TextEncoder().encode(JSON.stringify(data));
async function buildArchive(progress) {
  flushStats();
  const ids = await library.bookKeys();
  const clips = (await library.clips()).map(checkedClip);
  const ink = (await library.strokes()).map(checkedStroke);
  const values = {};
  for (const key of Object.keys(localStorage)) {
    if (preferences.includes(key) || historyKey.test(key)) values[key] = JSON.parse(localStorage.getItem(key));
  }
  const parts = [];
  let size = 0;
  async function write(bytes) {
    size += 36 + bytes.byteLength;
    if (size > maxFile || bytes.byteLength > maxRecord) throw Error(tooLarge);
    const length = new DataView(new ArrayBuffer(4));
    length.setUint32(0, bytes.byteLength);
    parts.push(new Blob([length, await digest(bytes), bytes]));
  }
  await write(encode({ format, created: Date.now(), ids, clips, ink, values }));
  for (const [i, id] of ids.entries()) {
    progress(i + 1, ids.length);
    const item = await library.get(id);
    check(item && (!item.hasArt || item.images?.length));
    const { images = [], ...book } = item;
    await write(encode({ book, count: images.length }));
    for (const image of images) await write(image.bytes);
    if (book.hasPdf) {
      const pdf = await library.pdfBytes(book.id);
      check(pdf);
      await write(pdf);
    }
  }
  return new Blob(parts, { type: "application/octet-stream" });
}

function reader(file) {
  let offset = 0;
  async function read(limit = maxRecord) {
    const header = new Uint8Array(await file.slice(offset, offset + 36).arrayBuffer());
    check(header.length === 36);
    const length = new DataView(header.buffer).getUint32(0);
    offset += 36;
    check(length > 0 && length <= limit && offset + length <= file.size);
    const bytes = new Uint8Array(await file.slice(offset, offset + length).arrayBuffer());
    offset += length;
    const hash = new Uint8Array(await digest(bytes));
    check(hash.every((value, i) => value === header[i + 4]));
    return bytes;
  }
  const json = async () => JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await read()));
  return { read, json, done: () => offset === file.size };
}

function checkedValues(values, normalize) {
  check(values && typeof values === "object" && !Array.isArray(values));
  const result = {};
  for (const [key, value] of Object.entries(values)) {
    if (key === "md-reader-settings") {
      check(value && typeof value === "object");
      result[key] = normalize(value);
    } else if (key === "md-reader-bionic") {
      check(value === 0 || value === 1);
      result[key] = value;
    } else if (key === "md-reader-pace") {
      const { samples, rate } = value;
      check(integer(samples) && Number.isFinite(rate) && rate >= 60 && rate <= 650);
      result[key] = { samples, rate };
    } else if (key === goalsKey) {
      const { minutes, books } = value;
      check(integer(minutes) && minutes > 0 && minutes <= 1440 && integer(books) && books > 0 && books <= 60);
      result[key] = { minutes, books };
    } else {
      const match = historyKey.exec(key);
      check(match);
      if (match[1] === "finished") {
        check(Array.isArray(value) && value.every(id => text(id) && /^[a-f0-9]{64}$/u.test(id)));
        result[key] = [...new Set(value)];
      } else {
        const last = new Date(Number(match[2]), Number(match[3]), 0).getDate();
        result[key] = {};
        for (const [day, { words, quick, seconds }] of Object.entries(value)) {
          check(/^[1-9]\d?$/u.test(day) && Number(day) <= last && integer(words) && integer(quick) &&
            quick <= words && Number.isFinite(seconds) && seconds >= 0);
          result[key][day] = { words, quick, seconds };
        }
      }
    }
  }
  return result;
}

function applyValues(values, useSettings) {
  const prior = new Map();
  function undo() {
    for (const [key, value] of [...prior].reverse()) {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    }
  }
  try {
    for (const key of [...preferences, ...Object.keys(values).filter(key => historyKey.test(key))]) {
      const previous = localStorage.getItem(key);
      let value = values[key];
      if (preferences.includes(key)) {
        if (!useSettings) continue;
      } else if (previous !== null) {
        const local = JSON.parse(previous);
        if (key.startsWith("md-reader-finished-")) value = [...new Set([...local, ...value])];
        else {
          for (const [day, entry] of Object.entries(value)) {
            if (!local[day] || local[day].seconds < entry.seconds) local[day] = entry;
          }
          value = local;
        }
      }
      prior.set(key, previous);
      if (value === undefined) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(value));
    }
  } catch (error) {
    undo();
    throw error;
  }
  return undo;
}

async function volume(input, expected) {
  const { book, count } = await input.json();
  const { id, title, source, author = "", kind, addedAt, openedAt, chapters, coverIndex, position } = book;
  check(id === expected && id === library.itemId(book) && [title, source, author].every(text));
  check(["epub", "text", "pdf", "document", "article", "markdown"].includes(kind));
  check(integer(addedAt) && integer(openedAt) && Array.isArray(chapters) && chapters.length);
  check(integer(count) && count <= 65535 && Boolean(count) === Boolean(book.hasArt));
  check(coverIndex == null || (integer(coverIndex) && coverIndex < count));
  const { chapter, block, word = 0, progress, image, within, start, quick } = position;
  check(integer(chapter) && chapter < chapters.length && integer(block) && integer(word) && fraction(progress));
  check((image == null || (Number.isSafeInteger(image) && image >= -1)) && (within == null || fraction(within)));
  const clean = chapters.map(part => {
    check(text(part.html) && text(part.title));
    return { title: part.title, html: cleanHtml(part.html), imageOnly: part.imageOnly === true };
  });
  const images = [];
  let remaining = 32 * MiB;
  for (let i = 0; i < count; i++) {
    const bytes = await input.read(Math.min(remaining, 8 * MiB));
    const type = rasterType(bytes);
    check(type);
    images.push({ type, bytes });
    remaining -= bytes.length;
  }
  let pdfData, pageMap;
  const { original, pdfPage, zoom } = position;
  if (book.hasPdf) {
    check(kind === "pdf" && Array.isArray(book.pageMap) && book.pageMap.length);
    pageMap = book.pageMap.map(point => {
      if (point === null) return null;
      check(integer(point.chapter) && point.chapter < chapters.length && integer(point.block));
      return { chapter: point.chapter, block: point.block };
    });
    check(!original || (integer(pdfPage) && pdfPage > 0 && pdfPage <= pageMap.length));
    pdfData = await input.read();
    check(new TextDecoder().decode(pdfData.subarray(0, 1024)).includes("%PDF-"));
  }
  return {
    book: { id, title, source, author, kind, addedAt, openedAt, chapters: clean, coverIndex, hasArt: Boolean(count),
      hasPdf: Boolean(pdfData), pageMap,
      position: { chapter, block, word, progress, image, within, original: original === true, pdfPage, pdfFocus: position.pdfFocus === true, zoom, start: typeof start === "boolean" ? start : undefined, quick: quick === true } },
    images, pdfData
  };
}

async function inspect(file, normalize) {
  if (file.size > maxFile) throw Error(tooLarge);
  const input = reader(file);
  const header = await input.json();
  check(header.format === format && integer(header.created) && Array.isArray(header.ids) && Array.isArray(header.clips));
  const { ids } = header;
  check(ids.every(text) && ids.length <= library.shelfLimit && new Set(ids).size === ids.length);
  const local = await library.bookKeys();
  const added = ids.filter(id => !local.includes(id));
  if (local.length + added.length > library.shelfLimit) throw Error("La biblioteca superaría las 60 lecturas. No se ha modificado nada.");
  const clips = header.clips.map(checkedClip);
  const ink = header.ink.map(checkedStroke);
  const values = checkedValues(header.values, normalize);
  return { input, ids, clips, ink, values, added: added.length, created: header.created };
}

async function restore({ input, ids, clips, ink, values }, useSettings, progress) {
  const key = Date.now() + "-" + crypto.randomUUID();
  try {
    for (const [i, id] of ids.entries()) {
      progress(i + 1, ids.length);
      const { book, images, pdfData } = await volume(input, id);
      await library.stage(key, book, images, pdfData);
    }
    check(input.done());
    return await library.publish(key, clips, ink, () => applyValues(values, useSettings));
  } finally {
    await library.clearStaging(key, key).catch(() => {});
  }
}

export function setupArchive(normalize, refresh) {
  const $ = id => document.getElementById(id);
  const dialog = $("archive");
  const download = $("archive-download");
  const status = $("archive-status");
  let pending;
  let busy = false;
  function reset() {
    pending = null;
    status.textContent = "";
    $("archive-review").hidden = true;
    if (!download.hidden) URL.revokeObjectURL(download.href);
    download.hidden = true;
    download.removeAttribute("href");
  }
  async function run(task) {
    if (busy) return;
    busy = true;
    const buttons = dialog.querySelectorAll("button");
    buttons.forEach(button => button.disabled = true);
    try {
      await task((i, total) => { status.textContent = "Procesando lectura " + i + " de " + total + "…"; });
    } catch (error) {
      reset();
      status.textContent = error.name === "QuotaExceededError" ? "Espacio insuficiente para restaurar la copia." :
        [invalid, tooLarge].includes(error.message) || error.message.startsWith("La biblioteca superaría") ? error.message :
        "No se pudo completar la operación. Comprueba el archivo y el espacio disponible.";
    } finally {
      busy = false;
      buttons.forEach(button => button.disabled = false);
    }
  }
  library.clearStaging("", String(Date.now() - 86400000)).catch(() => {});
  $("archive-open").onclick = () => { reset(); dialog.showModal(); };
  dialog.oncancel = event => { if (busy) event.preventDefault(); };
  dialog.onclose = reset;
  $("archive-create").onclick = () => run(async progress => {
    reset();
    status.textContent = "Preparando la copia…";
    const file = await buildArchive(progress);
    download.href = URL.createObjectURL(file);
    download.download = "Md-Reader-" + new Date().toISOString().slice(0, 10) + ".mdreader";
    download.hidden = false;
    const size = file.size < MiB ? Math.ceil(file.size / 1024) + " KiB" : (file.size / MiB).toFixed(1) + " MiB";
    download.textContent = "Guardar archivo · " + size;
    status.textContent = "Copia preparada. Pulsa Guardar archivo para descargarla.";
  });
  $("archive-select").onclick = () => $("archive-file").click();
  $("archive-file").onchange = event => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    run(async () => {
      reset();
      status.textContent = "Leyendo la copia…";
      pending = await inspect(file, normalize);
      const date = new Date(pending.created).toLocaleDateString("es");
      status.textContent = date + " · " + pending.ids.length + " lecturas (" + pending.added + " nuevas) · " + pending.clips.length + " subrayados · " + pending.ink.length + " trazos.";
      $("archive-settings").checked = preferences.every(key => localStorage.getItem(key) === null);
      $("archive-review").hidden = false;
    });
  };
  $("archive-apply").onclick = () => run(async progress => {
    const result = await restore(pending, $("archive-settings").checked, progress);
    reset();
    status.textContent = "Restauración completa · Lecturas añadidas " + result.books + " · Subrayados añadidos " + result.notes + ".";
    await refresh();
  });
}

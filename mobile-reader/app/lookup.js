import { definition, releaseDictionary, singleWord } from "./dictionary.js";
import { hitRange, pageSize, searchBook } from "./book-search.js";

const $ = selector => document.querySelector(selector);
const dialog = $("#lookup");
const query = $("#lookup-query");
const status = $("#lookup-status");
const results = $("#lookup-results");
const navigation = $("#lookup-nav");
const previous = $("#lookup-prev");
const next = $("#lookup-next");
const dictionary = $("#lookup-dictionary");
const book = $("#lookup-book");
const first = { chapter: 0, offset: 0 };

function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

export function setupLookup(reading, jump) {
  let request;
  let mode = "book";
  let term = "";
  let trail = [];
  let activeHit = null;

  function clear() {
    request?.abort();
    results.replaceChildren();
    navigation.hidden = true;
    status.textContent = "";
    $("#lookup-entry").href = "https://es.wiktionary.org/";
  }

  function switchMode(value) {
    clear();
    mode = value;
    const define = mode === "dictionary";
    book.setAttribute("aria-pressed", String(!define));
    dictionary.setAttribute("aria-pressed", String(define));
    query.placeholder = define ? "Palabra en español" : "Palabra o frase";
    query.setAttribute("aria-label", query.placeholder);
    $("#lookup-submit").textContent = define ? "Definir" : "Buscar";
    $("#lookup-source").hidden = !define;
  }

  async function define(signal) {
    const word = singleWord(term);
    if (!word) {
      status.textContent = "Escribe una sola palabra en español.";
      return;
    }
    const result = await definition(word);
    if (signal.aborted) return;
    if (!result) {
      status.textContent = "Sin definición local. Prueba en singular o en infinitivo.";
      return;
    }
    const { lemma, form, senses } = result;
    status.textContent = form === lemma ? lemma : `${form} · de ${lemma}`;
    const list = element("ol", "");
    for (const [part, gloss] of senses) {
      const row = element("li", "");
      row.append(element("small", part), element("p", gloss));
      list.append(row);
    }
    results.append(list);
    $("#lookup-entry").href = "https://es.wiktionary.org/wiki/" + encodeURIComponent(lemma);
  }

  async function find(signal, cursor) {
    const { item } = reading();
    const page = await searchBook(item.chapters, term, cursor, signal);
    if (!page || signal.aborted) return;
    const offset = (trail.length - 1) * pageSize;
    if (!page.hits.length) {
      status.textContent = "Sin coincidencias en este libro.";
      return;
    }
    status.textContent = page.next || offset
      ? `Coincidencias ${offset + 1}–${offset + page.hits.length}`
      : page.hits.length === 1 ? "1 coincidencia" : `${page.hits.length} coincidencias`;
    for (const hit of page.hits) {
      const button = element("button", "");
      const title = item.chapters[hit.chapter].title || "Lectura";
      button.append(element("small", `${hit.chapter + 1} · ${title}`), hit.before, element("mark", hit.match), hit.after);
      button.onclick = () => {
        if (reading()?.item !== item) return;
        dialog.close();
        activeHit = hit;
        jump(hit.chapter, () => hitRange(reading().blocks, hit));
        paint();
        results.querySelector("[aria-current]")?.removeAttribute("aria-current");
        button.setAttribute("aria-current", "true");
      };
      results.append(button);
    }
    navigation.hidden = !page.next && !offset;
    previous.disabled = !offset;
    next.disabled = !page.next;
    next.onclick = () => run([...trail, page.next]);
    previous.onclick = () => run(trail.slice(0, -1));
  }

  async function run(pages = [first]) {
    clear();
    term = query.value.trim();
    if (!term) return;
    trail = pages;
    query.blur();
    if (mode === "book") {
      activeHit = null;
      paint();
    }
    status.textContent = "Buscando…";
    request = new AbortController();
    const { signal } = request;
    try {
      if (mode === "dictionary") await define(signal);
      else await find(signal, pages.at(-1));
    } catch {
      if (!signal.aborted) status.textContent = mode === "dictionary"
        ? "Diccionario no disponible. Abre la app con conexión para descargarlo."
        : "No se ha podido buscar en el libro.";
    }
  }

  function open(word) {
    if (word) {
      switchMode("dictionary");
      query.value = word;
    }
    dialog.showModal();
    if (word) run();
    else if (!results.childElementCount) query.focus();
  }

  function paint() {
    CSS.highlights?.delete("found");
    if (!activeHit || !globalThis.Highlight || !CSS.highlights || reading()?.chapter !== activeHit.chapter) return;
    const range = hitRange(reading().blocks, activeHit);
    if (range) CSS.highlights.set("found", new Highlight(range));
  }

  function reset() {
    if (dialog.open) dialog.close();
    releaseDictionary();
    activeHit = null;
    paint();
    query.value = "";
    term = "";
    trail = [];
    next.onclick = previous.onclick = null;
    switchMode("book");
  }

  $("#lookup-open").onclick = () => open();
  $("#lookup-close").onclick = () => dialog.close();
  dialog.addEventListener("close", () => {
    request?.abort();
    if (status.textContent === "Buscando…") clear();
  });
  $("#lookup-form").onsubmit = event => {
    event.preventDefault();
    run();
  };
  query.oninput = clear;
  for (const button of [dictionary, book]) {
    button.onclick = () => {
      switchMode(button === dictionary ? "dictionary" : "book");
      if (query.value.trim()) run();
      else query.focus();
    };
  }
  addEventListener("keydown", event => {
    if (!reading() || reading().quick || $("dialog[open]") || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "f") return;
    event.preventDefault();
    if (mode !== "book") switchMode("book");
    open();
    query.select();
  });
  reset();
  return { open, reset, paint };
}

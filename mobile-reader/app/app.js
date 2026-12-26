// Md Reader for iPhone: open articles, books and text, read them with bionic
// emphasis or word-by-word Quick Read, and come back where you left off.
import { setupPaper } from "./paper.js";
import { setupArchive } from "./archive.js";
import { articleHeading, setupShare, sharedUrl, shortcutInput, sourceLink } from "./sharing.js";
import { cleanHtml, fromFile, fromText, fromWebPage, fromPdf } from "./sources.js";
import { capture, restore, leafBlocks, quickSession, chapterWeights } from "./position.js";
import { layoutPages, tapDirection } from "./pages.js";
import { setupStats, quickWord, flushStats } from "./stats.js";
import { chapterClock, recordTurn, resetClock, reloadPace } from "./pace.js";
import { setupLookup } from "./lookup.js";
import { setupNotebook } from "./notebook.js";
import { cover, resetShelf } from "./shelf.js";
import * as library from "./library.js";

const core = globalThis.MdReaderCore;
const bionic = globalThis.MdReaderBionic;
const quickRead = globalThis.MdReaderQuickRead;

const SETTINGS_KEY = "md-reader-settings";
const BIONIC_KEY = "md-reader-bionic";
const KIND_LABEL = { article: "Artículo", epub: "Libro", pdf: "PDF", markdown: "Markdown", text: "Texto", document: "Documento" };

const $ = (selector) => document.querySelector(selector);
const home = $("#home");
const readerScreen = $("#reader");
const content = $("#content");
const status = $("#status");

// ---------- Settings and themes ----------

const normalize = (input) => ({
  ...core.normalizeSettings(input),
  bed: input?.bed === true,
  // Older versions saved spread: true even when the reader never opted in.
  landscapeSpread: input?.landscapeSpread === true,
  flow: input?.flow === "scroll" ? "scroll" : "pages",
  spacing: [1.4, 1.6, 1.85].includes(input?.spacing) ? input.spacing : 1.6
});

const loadSettings = () => {
  try {
    return normalize(JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}"));
  } catch {
    return normalize({});
  }
};

let settings = loadSettings();
let bionicOn = localStorage.getItem(BIONIC_KEY) === "1";

const themeStyle = document.createElement("style");
themeStyle.textContent = core.themeCss(":root");
const bionicStyle = document.createElement("style");
document.head.append(themeStyle, bionicStyle);

const saveSettings = (patch) => {
  // A palette preview never changes text geometry. Keep the current page or scroll offset intact.
  const paletteOnly = Object.keys(patch).every(key => key === "theme" || key === "bed");
  const anchor = current && !paletteOnly && !quickRead.isOpen() ? bookmark() : null;
  const redraw = bionicOn && patch.bionicFixation !== undefined;
  settings = normalize({ ...settings, ...patch });
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  applySettings();
  if (anchor) {
    if (redraw) refreshBionic(anchor);
    else returnTo(anchor);
    rememberSoon();
  }
};

function applySettings() {
  const rootElement = document.documentElement;
  rootElement.dataset.theme = settings.theme;
  rootElement.toggleAttribute("data-bed", settings.bed);
  $("#bed").checked = settings.bed;
  readerScreen.classList.toggle("paged", settings.flow === "pages");
  const view = settings.flow === "pages" && settings.landscapeSpread ? "spread" : settings.flow;
  for (const button of document.querySelectorAll("[data-flow]")) {
    button.setAttribute("aria-checked", String(button.dataset.flow === view));
  }
  rootElement.style.setProperty("--reader-size", `${settings.readerFontSize}px`);
  rootElement.style.setProperty("--reader-width", `${settings.readerWidth}px`);
  rootElement.dataset.font = settings.readerFont;
  rootElement.style.setProperty("--leading", settings.spacing);
  rootElement.style.setProperty("--margin", settings.readerWidth < 680 ? "9vw" : settings.readerWidth > 680 ? "4vw" : "6vw");
  for (const option of document.querySelectorAll("[data-choice]")) {
    option.setAttribute("aria-checked", String(settings[option.dataset.choice] === Number(option.value)));
  }
  bionic.setSettings(settings);
  bionicStyle.textContent = bionic.css();
  const background = getComputedStyle(rootElement).getPropertyValue("--bg").trim();
  if (background) document.querySelector("meta[name='theme-color']").setAttribute("content", background);

  $("#size-value").textContent = `${settings.readerFontSize}px`;
  document.querySelectorAll("button[data-font]").forEach((button) => button.setAttribute("aria-checked", String(button.dataset.font === settings.readerFont)));
  const activeTheme = settings.bed ? "Modo cama" : core.THEMES[settings.theme]?.label || "Automático";
  for (const button of document.querySelectorAll("[data-open-themes]")) {
    button.setAttribute("aria-label", `Tema actual, ${activeTheme}. Cambiar tema`);
  }
  document.querySelectorAll("[data-theme-option]").forEach((button) => button.setAttribute("aria-checked", String(button.dataset.themeOption === settings.theme)));
  $("#fixation").value = String(settings.bionicFixation);
  for (const radio of document.querySelectorAll('#settings [role="radio"]')) {
    radio.tabIndex = radio.getAttribute("aria-checked") === "true" ? 0 : -1;
  }
  const preview = $("#bionic-preview");
  bionic.revertIn(preview);
  bionic.applyTo(preview);
}

$("#theme-options").innerHTML = core.THEME_NAMES.map((name) => {
  const theme = core.THEMES[name];
  const label = theme?.label || "Automático";
  const sample = theme
    ? `<span aria-hidden="true" style="background:${theme.bg};color:${theme.fg}">Aa</span>`
    : '<span aria-hidden="true" class="auto-sample"></span>';
  return `<button type="button" role="radio" class="swatch" data-theme-option="${name}" aria-label="${label}">${sample}${theme?.label || "Auto"}</button>`;
}).join("");

document.addEventListener("click", (event) => {
  const target = event.target.closest?.("button");
  if (!target) return;
  if (target.matches("[data-open-settings], [data-open-themes]")) {
    const themesOnly = target.hasAttribute("data-open-themes");
    const dialog = $("#settings");
    dialog.classList.toggle("themes-only", themesOnly);
    $("#settings-title").textContent = themesOnly ? "Tema de lectura" : "Lectura";
    dialog.showModal();
    dialog.querySelector(".sheet").scrollTop = 0;
  } else if (target.dataset.setting === "smaller") saveSettings({ readerFontSize: settings.readerFontSize - 1 });
  else if (target.dataset.setting === "bigger") saveSettings({ readerFontSize: settings.readerFontSize + 1 });
  else if (target.dataset.choice) saveSettings({ [target.dataset.choice]: Number(target.value) });
  else if (target.dataset.flow) saveSettings({
    flow: target.dataset.flow === "scroll" ? "scroll" : "pages",
    landscapeSpread: target.dataset.flow === "spread"
  });
  else if (target.dataset.font) saveSettings({ readerFont: target.dataset.font });
  else if (target.dataset.themeOption) saveSettings({ theme: target.dataset.themeOption, bed: false });
});
$("#settings").addEventListener("keydown", (event) => {
  const group = event.target.closest('[role="radiogroup"]');
  const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
  if (!group || !step) return;
  event.preventDefault();
  const options = Array.from(group.children);
  const next = options[(options.indexOf(event.target) + step + options.length) % options.length];
  next.click();
  next.focus();
});

let quietOnClose = false;
$("#bed").addEventListener("change", event => {
  quietOnClose = event.target.checked;
  saveSettings({ bed: quietOnClose });
});
$("#settings").addEventListener("close", () => {
  if (quietOnClose && settings.bed && current && !readerScreen.classList.contains("quiet")) toggleControls();
  quietOnClose = false;
});
setupStats();
setupArchive(normalize, async () => {
  settings = loadSettings();
  bionicOn = localStorage.getItem(BIONIC_KEY) === "1";
  reloadPace();
  applySettings();
  await renderRecent();
});
$("#fixation").addEventListener("input", (event) => saveSettings({ bionicFixation: Number(event.target.value) }));
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applySettings);

// ---------- Status ----------

const setStatus = (message, kind = "info") => {
  status.textContent = message;
  status.dataset.kind = kind;
};

const busy = async (message, task) => {
  setStatus(message);
  home.setAttribute("aria-busy", "true");
  try {
    const result = await task();
    setStatus("");
    return result;
  } catch (error) {
    setStatus(error?.message || "Algo ha fallado.", "error");
    return null;
  } finally {
    home.removeAttribute("aria-busy");
  }
};

// ---------- Opening things ----------

async function openItem(item) {
  const id = library.itemId(item);
  const saved = await library.save({ ...item, id });
  // A fresh file or shared PDF opens as paper. Reload and Recents keep the chosen view.
  if (saved.hasPdf) saved.position = { ...saved.position, original: true };
  showReader(saved);
}

async function fetchArticle(address) {
  let url;
  try {
    url = new URL(address.trim());
  } catch {
    throw new Error("Ese enlace no parece una dirección web.");
  }
  if (!/^https?:$/u.test(url.protocol)) throw new Error("Solo puedo abrir enlaces http o https.");
  if (url.username || url.password) throw new Error("Usa un enlace público sin credenciales.");
  const response = await fetch(`api/fetch?url=${encodeURIComponent(url.href)}`, {
    headers: { Accept: "application/json, application/pdf" }
  });
  if (response.ok && response.headers.get("content-type")?.startsWith("application/pdf")) {
    const pdf = await fromPdf(await response.arrayBuffer(), url.pathname.split("/").pop() || "Documento.pdf");
    return { ...pdf, source: url.href };
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "No he podido descargar esa página.");
  return fromWebPage(data);
}

const readLink = (address) => {
  if (home.getAttribute("aria-busy") === "true") return;
  const link = sharedUrl(address) || address.trim();
  $("#link-input").value = link;
  $("#link-recovery").hidden = true;
  return busy("Abriendo enlace…", async () => {
    let item;
    try {
      item = await fetchArticle(link);
    } catch (error) {
      $("#link-form").hidden = false;
      $("#link-open").setAttribute("aria-expanded", "true");
      const original = sourceLink({ kind: "article", source: link });
      if (original) {
        $("#link-recovery").hidden = false;
        $("#link-recovery").href = original;
      }
      throw error;
    }
    await openItem(item);
    $("#link-input").value = "";
  });
};

$("#link-input").addEventListener("input", () => { $("#link-recovery").hidden = true; });
$("#link-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const value = $("#link-input").value;
  if (value.trim()) readLink(value);
});

$("#paste-link").addEventListener("click", async () => {
  try {
    const text = await navigator.clipboard.readText();
    const match = sharedUrl(text);
    if (!match) {
      setStatus("En el portapapeles no hay ningún enlace.", "error");
      return;
    }
    readLink(match);
  } catch {
    setStatus("No he podido leer el portapapeles. Pega el enlace en el campo.", "error");
    $("#link-input").focus();
  }
});

$("#file-input").addEventListener("change", (event) => {
  const file = event.target.files?.[0];
  event.target.value = "";
  if (!file) return;
  busy(`Abriendo «${file.name}»…`, async () => {
    const item = await fromFile(file, (page, total) => setStatus(`Leyendo el PDF: página ${page} de ${total}…`));
    await openItem(item);
  });
});

const pasteDialog = $("#paste-dialog");
$("#paste-text").addEventListener("click", () => {
  $("#paste-input").value = "";
  pasteDialog.showModal();
});
pasteDialog.addEventListener("close", () => {
  const text = $("#paste-input").value;
  if (pasteDialog.returnValue !== "read" || !text.trim()) return;
  busy("Preparando el texto…", () => openItem(fromText(text)));
});

// ---------- Recent list ----------

const host = (source) => {
  try {
    return new URL(source).hostname.replace(/^www\./u, "");
  } catch {
    return source;
  }
};

$("#link-open").onclick = () => {
  const form = $("#link-form");
  form.hidden = !form.hidden;
  $("#link-open").setAttribute("aria-expanded", String(!form.hidden));
  if (!form.hidden) $("#link-input").focus();
};

async function renderRecent() {
  const items = await library.list().catch(() => []);
  const list = $("#recent-list");
  resetShelf();
  const featured = $("#continue-list");
  list.replaceChildren();
  featured.replaceChildren();
  featured.hidden = items.length === 0;
  home.classList.toggle("populated", !!items.length);
  $("#link-form").hidden = items.length > 0;
  $("#link-open").hidden = !items.length;
  $("#link-open").setAttribute("aria-expanded", "false");
  $("#recent-empty").hidden = items.length > 0;
  $(".recent").hidden = items.length === 1;
  $("#shelf-count").textContent = items.length > 1 ? String(items.length - 1) : "";
  for (const [index, item] of items.entries()) {
    const row = document.createElement("li");
    const open = document.createElement("button");
    open.type = "button";
    open.className = "recent-item";
    const title = document.createElement("span");
    title.className = "recent-title";
    title.textContent = item.title;
    const meta = document.createElement("span");
    meta.className = "recent-meta";
    const percent = Math.round((item.position?.progress || 0) * 100);
    const bar = document.createElement("span");
    bar.className = "recent-progress";
    bar.style.setProperty("--done", `${percent}%`);
    const details = document.createElement("span");
    details.className = "book-details";
    const kicker = document.createElement("span");
    kicker.className = "book-kicker";
    kicker.textContent = percent >= 100 ? "Última lectura" : "Continúa leyendo";
    const progress = document.createElement("span");
    progress.className = "book-progress";
    progress.append(bar, `${percent} %`);
    meta.textContent = [KIND_LABEL[item.kind] || "Lectura", item.author].filter(Boolean).join(" · ");
    if (index === 0) details.append(kicker);
    details.append(title, meta, progress);
    open.append(cover(item), details);
    open.addEventListener("click", async () => {
      const full = await library.get(item.id);
      if (full) showReader(full);
    });
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "recent-remove";
    remove.setAttribute("aria-label", `Quitar «${item.title}» de Recientes`);
    remove.textContent = "×";
    remove.addEventListener("click", async () => {
      await library.remove(item.id);
      renderRecent();
    });
    row.append(open, remove);
    (index === 0 ? featured : list).append(row);
  }
}

// ---------- Reader ----------

let current = null;
let saveTimer = 0;

function jumpToText(chapter, find) {
  const previous = bookmark();
  if (chapter !== current.chapter) renderChapter(chapter);
  const target = find();
  const index = target ? current.blocks.findIndex(block => block.contains(target.startContainer)) : -1;
  if (index < 0) {
    if (previous.chapter !== current.chapter) renderChapter(previous.chapter, previous);
    alert("No se encuentra la cita en esta edición. Sigue guardada en el cuaderno.");
    return;
  }
  const prefix = document.createRange();
  prefix.selectNodeContents(current.blocks[index]);
  prefix.setEnd(target.startContainer, target.startOffset);
  // A substring can start in the middle of a word. Resume at that word.
  const before = prefix.toString();
  const word = core.tokenize(before.replace(/\S+$/u, "")).length;
  returnTo({ chapter, block: index, word, start: false });
  savePosition();
}

const lookup = setupLookup(() => current, jumpToText);
const notes = setupNotebook(() => current, jumpToText, lookup.open);

const bar = $(".reader-bar");
const dock = $(".reader-dock");
const topEdge = () => Math.max(0, bar.getBoundingClientRect().bottom);

function bookmark() {
  if (current.quick) return current.quick.locate(current.quick.state.index) || current.item.position;
  // Preserve the exact word even if several words share a line or the last
  // screen is too short to align the chosen word with the top.
  if (current.pages || (current.anchor && Math.abs(scrollY - current.anchorY) < 2)) return current.anchor;
  current.anchor = { chapter: current.chapter, ...capture(current.blocks, topEdge()) };
  current.anchorY = scrollY;
  return current.anchor;
}

function returnTo(anchor) {
  CSS.highlights?.delete("resume");
  if (settings.flow === "pages") {
    window.scrollTo(0, 0);
    // Base this on usable space, including safe areas, rather than a device name.
    const { clientWidth, clientHeight } = readerScreen;
    const spread = settings.landscapeSpread && clientWidth > clientHeight && clientWidth >= 640 && clientHeight >= 440;
    readerScreen.classList.toggle("book", spread);
    current.pages = layoutPages(content, spread);
    current.page = current.pages.restore(current.blocks, anchor);
  } else {
    current.pages = null;
    readerScreen.classList.remove("book");
    content.parentElement.classList.remove("spread");
    content.style.removeProperty("--leaf-height");
    const image = content.querySelectorAll("img")[anchor.image];
    if (image) window.scrollBy(0, image.getBoundingClientRect().top - topEdge());
    else restore(current.blocks, anchor, topEdge());
  }
  resetClock();
  current.anchor = anchor;
  current.anchorY = scrollY;
  updateProgress();
}

const illustration = $("#illustration");
const zoom = illustration.querySelector("img");
illustration.addEventListener("close", () => zoom.removeAttribute("src"));
zoom.addEventListener("click", () => illustration.close());

function releaseImages() {
  if (illustration.open) illustration.close();
  current.imageUrls?.forEach((url) => URL.revokeObjectURL(url));
}

function attachImages() {
  const urls = new Map();
  current.imageUrls = urls;
  for (const img of content.querySelectorAll("img")) {
    const index = Number(img.dataset.illustration);
    const data = current.item.images?.[index];
    if (!(data?.bytes instanceof Uint8Array)) {
      img.remove();
      continue;
    }
    if (!urls.has(index)) urls.set(index, URL.createObjectURL(new Blob([data.bytes], { type: data.type })));
    img.addEventListener("load", () => {
      if (!content.contains(img) || current.quick) return;
      if (current.pages || Math.abs(scrollY - current.anchorY) < 2) returnTo(current.anchor);
    });
    img.addEventListener("error", () => img.replaceWith(img.alt));
    img.src = urls.get(index);
    img.tabIndex = 0;
    img.setAttribute("role", "button");
    img.setAttribute("aria-label", "Ampliar " + (img.alt || "imagen"));
    const enlarge = (event) => {
      event.preventDefault();
      event.stopPropagation();
      zoom.src = img.src;
      zoom.alt = img.alt;
      illustration.showModal();
    };
    img.addEventListener("click", enlarge);
    img.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") enlarge(event);
    });
  }
}

function renderChapter(index, position) {
  clearTimeout(saveTimer);
  const { item } = current;
  current.chapter = core.clamp(index, 0, item.chapters.length - 1);
  const chapter = item.chapters[current.chapter];
  releaseImages();
  content.innerHTML = cleanHtml(chapter.html);
  attachImages();
  if (bionicOn) bionic.applyTo(content);
  if (current.chapter === 0) articleHeading(item, content);
  current.blocks = leafBlocks(content);
  current.clock = chapterClock(current.blocks);
  lookup.paint();
  notes.paint().catch(() => {});

  const many = item.chapters.length > 1;
  $("#chapter-label").textContent = many ? `${current.chapter + 1} / ${item.chapters.length}` : "";
  $("#prev-chapter").hidden = !many || current.chapter === 0;
  $("#next-chapter").hidden = !many || current.chapter === item.chapters.length - 1;
  $("#toc-open").hidden = !many;
  current.subtitle = many ? `${current.chapter + 1} / ${item.chapters.length} · ${chapter.title}` : item.author || host(item.source);

  $("#chapter-kicker").hidden = !many;
  $("#chapter-kicker").textContent = [item.kind === "epub" ? "Capítulo" : "Parte", current.chapter + 1, "de", item.chapters.length].join(" ");
  returnTo(position || { chapter: current.chapter, block: 0, word: 0, start: true });
}

function updateProgress() {
  if (!current) return;
  const scrollable = document.documentElement.scrollHeight - innerHeight;
  const { pages, page, chapter, item } = current;
  let within = scrollable > 0 ? core.clamp(scrollY / scrollable, 0, 1) : 1;
  if (pages) {
    const last = pages.first(pages.count - 1);
    const end = Math.min(page + pages.step, pages.count);
    const label = end === page + 1 ? String(end) : `${page + 1}–${end}`;
    within = last === 0 ? 1 : page / last;
    $("#page-number").textContent = `${label} / ${pages.count}`;
    $("#page-number").setAttribute("aria-label", `Página ${label} de ${pages.count} del capítulo`);
    $("#prev-page").disabled = page === 0 && chapter === 0;
    $("#next-page").disabled = page === last && chapter === item.chapters.length - 1;
  }
  const time = current.clock.label(pages ? current.anchor : null, within);
  const summary = [time, current.subtitle].filter(Boolean).join(" · ");
  if ($("#reader-meta").textContent !== summary) {
    $("#reader-meta").textContent = summary;
    $("#reader-meta").title = time ? `Tiempo estimado hasta el fin del capítulo, ${time}` : "";
  }
  const progress = current.weight(current.chapter, within);
  $("#progress-fill").style.width = `${(progress * 100).toFixed(1)}%`;
  $("#percent").textContent = `${Math.round(progress * 100)} %`;
  current.progress = progress;
}

function savePosition() {
  if (!current) return;
  clearTimeout(saveTimer);
  const anchor = bookmark();
  const progress = current.quick && anchor.quick ? current.weight(anchor.chapter, anchor.within) : current.progress;
  const position = paper.position() || { ...anchor, progress, ...(current.item.kind === "pdf" && { original: false }) };
  current.item.position = position;
  library.savePosition(current.item.id, position).catch(() => {});
}

function rememberSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(savePosition, 350);
}

addEventListener("scroll", () => {
  if (!current || current.quick || current.pages) return;
  if (Math.abs(scrollY - current.anchorY) >= 2) CSS.highlights?.delete("resume");
  updateProgress();
  rememberSoon();
}, { passive: true });

// Width changes reflow text. Height-only Safari toolbar changes must never
// pull the reader back to an old scroll position.
addEventListener("resize", () => {
  if (!current || current.quick) return;
  if ((current.pages || current.width !== innerWidth) && current.anchor) returnTo(current.anchor);
  else updateProgress();
  current.width = innerWidth;
});

// IndexedDB writes can be cancelled as the document unloads. Keep a small,
// synchronous checkpoint in this tab only. Never copy a book or its images.
const RELOAD_KEY = "md-reader-reload";
function suspend() {
  flushStats();
  if (!current) return;
  current.quick?.pause();
  savePosition();
  try {
    sessionStorage.setItem(RELOAD_KEY, JSON.stringify({
      id: current.item.id, position: current.item.position,
      quick: Boolean(current.quick), quiet: readerScreen.classList.contains("quiet"),
      draft: notes.pending()
    }));
  } catch { /* IndexedDB is still the durable fallback. */ }
}

function takeCheckpoint() {
  try {
    const value = sessionStorage.getItem(RELOAD_KEY);
    sessionStorage.removeItem(RELOAD_KEY);
    return JSON.parse(value);
  } catch { return null; }
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) suspend();
  resetClock();
});
new MutationObserver(resetClock).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["open"] });
addEventListener("pagehide", suspend);

function showReader(item, resume = false) {
  current = { item, chapter: 0, blocks: [], weight: chapterWeights(item.chapters), width: innerWidth };
  $("#reader-title").textContent = item.title;
  document.title = `${item.title} · Md Reader`;
  home.hidden = true;
  readerScreen.hidden = false;
  readerScreen.dataset.kind = item.kind;
  $("#quiet").setAttribute("aria-pressed", "false");
  setBionicButton();
  const position = item.position || { chapter: 0, block: 0 };
  $("#pdf-open").hidden = item.kind !== "pdf";
  $("#paper-share").hidden = $("#share-link").hidden = !sourceLink(item);
  renderChapter(position.chapter || 0, position);
  document.fonts.ready.then(() => {
    if (current?.item === item && !current.quick && current.anchor && Math.abs(current.anchorY - scrollY) < 2) {
      returnTo(current.anchor);
    }
  });
  content.focus({ preventScroll: true });
  if (settings.bed && !resume) toggleControls();
  if (!resume) history.pushState({ reading: item.id }, "");
  history.scrollRestoration = "manual";
  if (item.hasPdf && position.original !== false) paper.open(item, position);
}

function showHome() {
  takeCheckpoint();
  quickRead.close();
  savePosition();
  CSS.highlights?.delete("resume");
  readerScreen.classList.remove("quiet");
  if ($("#paper").open) paper.close();
  if (current) releaseImages();
  current = null;
  lookup.reset();
  notes.paint();
  readerScreen.hidden = true;
  home.hidden = false;
  document.title = "Md Reader";
  content.replaceChildren();
  renderRecent();
}

setupShare(() => current?.item);
const goBack = () => history.state?.reading ? history.back() : showHome();
$("#back").addEventListener("click", goBack);
const paper = setupPaper(goBack, spot => {
  renderChapter(spot.chapter, spot);
  content.focus({ preventScroll: true });
  savePosition();
}, savePosition, () => bionicOn ? settings : null, toggleBionic);
$("#pdf-open").onclick = () => {
  if (!current.item.hasPdf) {
    alert("Esta lectura solo conserva texto. Abre el mismo PDF desde la biblioteca para recuperar la vista original.");
    return;
  }
  paper.open(current.item, bookmark());
};
addEventListener("popstate", () => current && showHome());

$("#prev-chapter").addEventListener("click", () => {
  renderChapter(current.chapter - 1);
  savePosition();
});
$("#next-chapter").addEventListener("click", () => {
  renderChapter(current.chapter + 1);
  savePosition();
});

const setBionicButton = () => $("#bionic-toggle").setAttribute("aria-pressed", String(bionicOn));
function toggleBionic() {
  bionicOn = !bionicOn;
  localStorage.setItem(BIONIC_KEY, bionicOn ? "1" : "0");
  setBionicButton();
}

// Keep the loaded illustrations, math and block anchors in place. Only
// replace the text runs and rebuild highlights that point into those runs.
function refreshBionic(anchor) {
  bionic.revertIn(content);
  if (bionicOn) bionic.applyTo(content);
  lookup.paint();
  notes.paint().catch(() => {});
  returnTo(anchor);
}

$("#bionic-toggle").addEventListener("click", () => {
  const anchor = bookmark();
  toggleBionic();
  refreshBionic(anchor);
  rememberSoon();
});

$("#toc-open").addEventListener("click", () => {
  const list = $("#toc-list");
  list.replaceChildren(
    ...current.item.chapters.map((chapter, index) => {
      const row = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = chapter.title;
      if (index === current.chapter) button.setAttribute("aria-current", "true");
      button.addEventListener("click", () => {
        $("#toc").close();
        if (index !== current.chapter) renderChapter(index);
        content.focus({ preventScroll: true });
        savePosition();
      });
      row.append(button);
      return row;
    })
  );
  $("#toc").showModal();
  list.querySelector("[aria-current]")?.scrollIntoView({ block: "center" });
});

function toggleControls() {
  const anchor = bookmark();
  const focus = document.activeElement;
  const quiet = readerScreen.classList.toggle("quiet");
  returnTo(anchor);
  $("#quiet").setAttribute("aria-pressed", String(quiet));
  if (quiet) (focus === $("#quiet") ? $("#reveal") : content).focus({ preventScroll: true });
  else if (focus === $("#reveal")) $("#quiet").focus({ preventScroll: true });
}

$("#quiet").addEventListener("click", toggleControls);
$("#reveal").addEventListener("click", toggleControls);
readerScreen.addEventListener("focusin", (event) => {
  if (readerScreen.classList.contains("quiet") && event.target.closest("button:not(#reveal)")) toggleControls();
});

function openPage(index, learn = false) {
  CSS.highlights?.delete("resume");
  current.page = current.pages.show(index);
  const next = { chapter: current.chapter, ...current.pages.capture(current.blocks, current.page) };
  if (learn) recordTurn(current.clock.at(next) - current.clock.at(current.anchor));
  current.anchor = next;
  resetClock();
  updateProgress();
  rememberSoon();
}

function turnPage(direction) {
  if (current.pages) {
    const page = current.page + direction * current.pages.step;
    if (page >= 0 && page < current.pages.count) openPage(page, direction > 0);
    else if (current.item.chapters[current.chapter + direction]) {
      if (direction > 0) recordTurn(current.clock.total - current.clock.at(current.anchor));
      renderChapter(current.chapter + direction);
      if (direction < 0) openPage(current.pages.count - 1);
      savePosition();
    }
    return;
  }
  const atEnd = scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
  const next = current.chapter + direction;
  if ((direction > 0 && atEnd) || (direction < 0 && scrollY <= 1)) {
    if (!current.item.chapters[next]) return;
    renderChapter(next);
    if (direction < 0) scrollTo(0, document.documentElement.scrollHeight);
    savePosition();
    return;
  }
  const bottom = Math.min(innerHeight, dock.getBoundingClientRect().top);
  const line = parseFloat(getComputedStyle(content).lineHeight);
  scrollBy(0, direction * Math.max(line, Math.floor((bottom - topEdge()) / line) * line));
  bookmark();
}

$("#prev-page").addEventListener("click", () => turnPage(-1));
$("#next-page").addEventListener("click", () => turnPage(1));
const windowEl = $(".page-window");
new ResizeObserver(() => {
  if (current?.pages && !current.quick && current.anchor) returnTo(current.anchor);
}).observe(windowEl);

// Links and illustrations in other columns may receive keyboard focus.
// Reveal the matching page without moving the document.
content.addEventListener("focusin", (event) => {
  if (!current?.pages || event.target === content) return;
  const rect = event.target.getClientRects()[0];
  if (!rect) return;
  const index = current.pages.column(rect);
  if (index >= 0 && index < current.pages.count && current.pages.first(index) !== current.page) openPage(index);
});

let startTouch;
windowEl.addEventListener("touchstart", (event) => {
  startTouch = current.pages && event.touches.length === 1 ? event.touches[0] : null;
}, { passive: true });
windowEl.addEventListener("touchend", (event) => {
  if (!startTouch || !getSelection()?.isCollapsed || window.visualViewport?.scale > 1) return;
  const end = event.changedTouches[0];
  const dx = end.clientX - startTouch.clientX;
  const dy = end.clientY - startTouch.clientY;
  startTouch = null;
  if (Math.abs(dx) < 44 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
  event.preventDefault();
  turnPage(dx < 0 ? 1 : -1);
}, { passive: false });

readerScreen.addEventListener("click", (event) => {
  if (!event.target.closest(".page") && !(current?.pages && event.target === readerScreen)) return;
  if (window.visualViewport?.scale > 1) return;
  if (event.target.closest("a, pre, table, summary, img") || !getSelection()?.isCollapsed || event.detail > 1) return;
  const direction = tapDirection(readerScreen, event.clientX);
  if (settings.bed && event.clientY > innerHeight * 2 / 3) turnPage(1);
  else if (direction) turnPage(direction);
  else toggleControls();
});

addEventListener("keydown", (event) => {
  if (!current || current.quick || $("dialog[open]") || event.altKey || event.ctrlKey || event.metaKey) return;
  if (current.pages && (event.key === "PageDown" || event.key === "PageUp")) {
    event.preventDefault();
    turnPage(event.key === "PageDown" ? 1 : -1);
  }
  if (event.key === "Escape" && readerScreen.classList.contains("quiet")) toggleControls();
  if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
    event.preventDefault();
    turnPage(event.key === "ArrowRight" ? 1 : -1);
  }
});

$("#quick-open").addEventListener("click", () => {
  const { item, chapter, blocks } = current;
  const session = quickSession(item, chapter, blocks, bookmark(), cleanHtml);
  clearTimeout(saveTimer);
  const player = quickRead.open({
    tokens: session.tokens,
    startIndex: session.startIndex,
    nextTokens: session.read,
    title: item.title,
    settings,
    onSettingsChange: saveSettings,
    onWord: quickWord,
    onClose: (index) => {
      flushStats();
      if (current) current.width = innerWidth;
      if (!current || current.item !== item) return;
      current.quick = null;
      const spot = session.locate(index);
      if (!spot) return;
      if (spot.chapter !== current.chapter) renderChapter(spot.chapter, spot);
      else returnTo(spot);
      savePosition();
    }
  });
  if (settings.bed) {
    const overlay = player.host.shadowRoot.querySelector(".overlay");
    const palette = getComputedStyle(document.documentElement);
    overlay.style.colorScheme = "dark";
    for (const key of ["--bg", "--fg", "--muted", "--line", "--panel", "--accent", "--link", "--code", "--mark"]) {
      overlay.style.setProperty(key, palette.getPropertyValue(key));
    }
  }
  current.quick = { ...player, locate: session.locate };
});

// ---------- Start ----------

async function start() {
  applySettings();
  await renderRecent();
  library.askToPersist();
  if ("serviceWorker" in navigator && isSecureContext) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
  // Links shared from Chrome through the iOS Shortcut arrive as ?url=… (or ?text=…).
  const checkpoint = takeCheckpoint();
  const shared = shortcutInput(location);
  if (shared) {
    history.replaceState(null, "", location.pathname);
    // A Shortcut can navigate away before the previous tab's debounced save.
    if (typeof checkpoint?.id === "string" && Number.isInteger(checkpoint.position?.chapter)) {
      await library.savePosition(checkpoint.id, checkpoint.position).catch(() => {});
    }
    const match = sharedUrl(shared);
    if (match) readLink(match);
    else busy("Preparando el texto…", () => openItem(fromText(shared)));
  } else if (history.state?.reading) {
    const id = history.state.reading;
    const item = await library.get(id).catch(() => null);
    if (history.state?.reading !== id || current) return;
    if (!item) {
      history.replaceState(null, "");
      return;
    }
    const saved = checkpoint?.id === id && item.chapters[checkpoint.position?.chapter] ? checkpoint : null;
    if (saved) item.position = saved.position;
    showReader(item, true);
    if (saved?.quiet) toggleControls();
    if (saved?.quick) $("#quick-open").click();
    if (saved) savePosition();
    if (saved?.draft) await notes.resume(saved.draft).catch(() => {});
  }
}

start();

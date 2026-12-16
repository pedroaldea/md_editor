// Md Reader for iPhone: open articles, books and text, read them with bionic
// emphasis or word-by-word Quick Read, and come back where you left off.
import { cleanHtml, fromFile, fromText, fromWebPage } from "./sources.js";
import * as library from "./library.js";

const core = globalThis.MdReaderCore;
const bionic = globalThis.MdReaderBionic;
const quickRead = globalThis.MdReaderQuickRead;

const SETTINGS_KEY = "md-reader-settings";
const BIONIC_KEY = "md-reader-bionic";
const BLOCK = "p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, dd, dt, figcaption, td, th";
const URL_IN_TEXT = /https?:\/\/[^\s<>"']+/iu;
const KIND_LABEL = { article: "Artículo", epub: "Libro", pdf: "PDF", markdown: "Markdown", text: "Texto", document: "Documento" };

const $ = (selector) => document.querySelector(selector);
const home = $("#home");
const readerScreen = $("#reader");
const content = $("#content");
const status = $("#status");

// ---------- Settings and themes ----------

const loadSettings = () => {
  try {
    return core.normalizeSettings(JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}"));
  } catch {
    return core.normalizeSettings({});
  }
};

let settings = loadSettings();
let bionicOn = localStorage.getItem(BIONIC_KEY) === "1";

const themeStyle = document.createElement("style");
themeStyle.textContent = core.themeCss(":root");
const bionicStyle = document.createElement("style");
document.head.append(themeStyle, bionicStyle);

const saveSettings = (patch) => {
  settings = core.normalizeSettings({ ...settings, ...patch });
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  applySettings();
};

function applySettings() {
  const rootElement = document.documentElement;
  rootElement.dataset.theme = settings.theme;
  rootElement.style.setProperty("--reader-size", `${settings.readerFontSize}px`);
  rootElement.style.setProperty("--reader-width", `${settings.readerWidth}px`);
  rootElement.dataset.font = settings.readerFont;
  bionic.setSettings(settings);
  bionicStyle.textContent = bionic.css();
  const background = getComputedStyle(rootElement).getPropertyValue("--bg").trim();
  if (background) document.querySelector("meta[name='theme-color']").setAttribute("content", background);

  $("#size-value").textContent = `${settings.readerFontSize}px`;
  document.querySelectorAll("[data-font]").forEach((button) => button.setAttribute("aria-checked", String(button.dataset.font === settings.readerFont)));
  document.querySelectorAll("[data-theme-option]").forEach((button) => button.setAttribute("aria-checked", String(button.dataset.themeOption === settings.theme)));
  $("#fixation").value = String(settings.bionicFixation);
  const preview = $("#bionic-preview");
  bionic.revertIn(preview);
  bionic.applyTo(preview);
}

$("#theme-options").innerHTML = core.THEME_NAMES.map((name) => {
  const theme = core.THEMES[name];
  const fill = theme ? theme.bg : "linear-gradient(135deg, #fbfaf7 50%, #131312 50%)";
  const label = theme ? theme.label : "Automático";
  return `<button type="button" role="radio" class="swatch" data-theme-option="${name}" aria-label="${label}" title="${label}"><span style="background:${fill}"></span></button>`;
}).join("");

document.addEventListener("click", (event) => {
  const target = event.target.closest?.("button");
  if (!target) return;
  if (target.matches("[data-open-settings]")) $("#settings").showModal();
  else if (target.dataset.setting === "smaller") saveSettings({ readerFontSize: settings.readerFontSize - 1 });
  else if (target.dataset.setting === "bigger") saveSettings({ readerFontSize: settings.readerFontSize + 1 });
  else if (target.dataset.font) saveSettings({ readerFont: target.dataset.font });
  else if (target.dataset.themeOption) saveSettings({ theme: target.dataset.themeOption });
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
  const response = await fetch(`api/fetch?url=${encodeURIComponent(url.href)}`);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "No he podido descargar esa página.");
  return fromWebPage(data);
}

const readLink = (address) =>
  busy("Descargando el artículo…", async () => {
    const item = await fetchArticle(address);
    await openItem(item);
    $("#link-input").value = "";
  });

$("#link-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const value = $("#link-input").value;
  if (value.trim()) readLink(value);
});

$("#paste-link").addEventListener("click", async () => {
  try {
    const text = await navigator.clipboard.readText();
    const match = text.match(URL_IN_TEXT);
    if (!match) {
      setStatus("En el portapapeles no hay ningún enlace.", "error");
      return;
    }
    $("#link-input").value = match[0];
    readLink(match[0]);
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

async function renderRecent() {
  const items = await library.list().catch(() => []);
  const list = $("#recent-list");
  list.replaceChildren();
  $("#recent-empty").hidden = items.length > 0;
  for (const item of items) {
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
    meta.textContent = [KIND_LABEL[item.kind] || "Lectura", item.author || host(item.source), `${percent} %`].filter(Boolean).join(" · ");
    const bar = document.createElement("span");
    bar.className = "recent-progress";
    bar.style.setProperty("--done", `${percent}%`);
    open.append(title, meta, bar);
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
    list.append(row);
  }
}

// ---------- Reader ----------

let current = null;
let saveTimer = 0;

const leafBlocks = (container) =>
  Array.from(container.querySelectorAll(BLOCK)).filter((element) => !element.querySelector(BLOCK));

const blockText = (element) => element.textContent.replace(/\s+/gu, " ").trim();

function renderChapter(index, block = 0) {
  const { item } = current;
  current.chapter = core.clamp(index, 0, item.chapters.length - 1);
  const chapter = item.chapters[current.chapter];
  content.innerHTML = cleanHtml(chapter.html);
  if (bionicOn) bionic.applyTo(content);
  current.blocks = leafBlocks(content);

  const many = item.chapters.length > 1;
  $("#chapter-label").textContent = many ? `${current.chapter + 1} / ${item.chapters.length}` : "";
  $("#prev-chapter").hidden = !many || current.chapter === 0;
  $("#next-chapter").hidden = !many || current.chapter === item.chapters.length - 1;
  $("#toc-open").hidden = !many;
  $("#reader-meta").textContent = many ? chapter.title : item.author || host(item.source);

  const target = current.blocks[block];
  if (target && block > 0) target.scrollIntoView({ block: "start" });
  else window.scrollTo(0, 0);
  updateProgress();
}

function visibleBlock() {
  const top = $(".reader-bar").getBoundingClientRect().bottom + 4;
  const index = current.blocks.findIndex((element) => element.getBoundingClientRect().bottom > top);
  return Math.max(0, index);
}

function updateProgress() {
  if (!current) return;
  const scrollable = document.documentElement.scrollHeight - innerHeight;
  const within = scrollable > 0 ? core.clamp(scrollY / scrollable, 0, 1) : 1;
  const progress = (current.chapter + within) / current.item.chapters.length;
  $("#progress-fill").style.width = `${(progress * 100).toFixed(1)}%`;
  current.progress = progress;
}

function savePosition() {
  if (!current) return;
  const position = { chapter: current.chapter, block: visibleBlock(), progress: current.progress || 0 };
  current.item.position = position;
  library.savePosition(current.item.id, position).catch(() => {});
}

addEventListener(
  "scroll",
  () => {
    if (!current) return;
    updateProgress();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(savePosition, 400);
  },
  { passive: true }
);
document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && savePosition());

function showReader(item) {
  current = { item, chapter: 0, blocks: [] };
  $("#reader-title").textContent = item.title;
  document.title = `${item.title} · Md Reader`;
  home.hidden = true;
  readerScreen.hidden = false;
  setBionicButton();
  const position = item.position || { chapter: 0, block: 0 };
  renderChapter(position.chapter || 0, position.block || 0);
  history.pushState({ reading: item.id }, "");
}

function showHome() {
  savePosition();
  quickRead.close();
  current = null;
  readerScreen.hidden = true;
  home.hidden = false;
  document.title = "Md Reader";
  content.replaceChildren();
  renderRecent();
}

$("#back").addEventListener("click", () => (history.state?.reading ? history.back() : showHome()));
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
$("#bionic-toggle").addEventListener("click", () => {
  bionicOn = !bionicOn;
  localStorage.setItem(BIONIC_KEY, bionicOn ? "1" : "0");
  setBionicButton();
  const block = visibleBlock();
  if (bionicOn) bionic.applyTo(content);
  else bionic.revertIn(content);
  current.blocks = leafBlocks(content);
  current.blocks[block]?.scrollIntoView({ block: "start" });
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
        renderChapter(index);
        savePosition();
      });
      row.append(button);
      return row;
    })
  );
  $("#toc").showModal();
  list.querySelector("[aria-current]")?.scrollIntoView({ block: "center" });
});

/** Quick Read from the paragraph on screen to the end of the reading. */
$("#quick-open").addEventListener("click", () => {
  const { item } = current;
  const startBlock = visibleBlock();
  const map = [];
  const parts = [];
  let tokens = 0;
  const add = (chapter, block, text) => {
    if (!text) return;
    map.push({ chapter, block, start: tokens });
    tokens += core.tokenize(text).length;
    parts.push(text);
  };
  current.blocks.slice(startBlock).forEach((element, offset) => add(current.chapter, startBlock + offset, blockText(element)));
  const holder = document.createElement("div");
  for (let chapter = current.chapter + 1; chapter < item.chapters.length; chapter += 1) {
    holder.innerHTML = cleanHtml(item.chapters[chapter].html);
    leafBlocks(holder).forEach((element, block) => add(chapter, block, blockText(element)));
  }

  quickRead.open({
    text: parts.join("\n\n"),
    title: item.title,
    settings,
    onSettingsChange: (patch) => saveSettings(patch),
    onClose: (index) => {
      if (!current || current.item !== item) return;
      let spot = map[0];
      for (const entry of map) {
        if (entry.start > index) break;
        spot = entry;
      }
      if (!spot) return;
      if (spot.chapter !== current.chapter) renderChapter(spot.chapter, spot.block);
      else current.blocks[spot.block]?.scrollIntoView({ block: "start" });
      updateProgress();
      savePosition();
    }
  });
});

// ---------- Start ----------

async function start() {
  applySettings();
  await renderRecent();
  library.askToPersist();
  if ("serviceWorker" in navigator && location.protocol === "https:") {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
  // Links shared from Chrome through the iOS Shortcut arrive as ?url=… (or ?text=…).
  const params = new URLSearchParams(location.search);
  const shared = params.get("url") || params.get("text") || "";
  if (shared) {
    history.replaceState(null, "", location.pathname);
    const match = shared.match(URL_IN_TEXT);
    if (match) readLink(match[0]);
    else busy("Preparando el texto…", () => openItem(fromText(shared)));
  }
}

start();

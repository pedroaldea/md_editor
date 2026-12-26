import { tapDirection } from "./pages.js";
import { focusScale } from "./pdf-focus.js";
import { emphasizePage, prefixMask, textGuide } from "./pdf-lines.js";
import { setupInk } from "./ink.js";
import { pdfTask } from "./sources.js";
import { pdfBytes } from "./library.js";

const $ = id => document.getElementById(id);
const dialog = $("paper");
const area = $("paper-area");
const canvas = $("paper-canvas");
const sheet = $("paper-sheet");
const field = $("paper-page");
const status = $("paper-status");
const zooms = [1, 1.5, 2, 2.5, 3, 4, 5, 6];
const clamp = (x, max) => Math.min(max, Math.max(1, x));

export function setupPaper(back, returnText, save, bioSettings, toggleBio) {
  const ink = setupInk();
  let session;
  let rendering;
  let sequence = 0;
  let later, centerTap;
  let areaWidth, areaHeight;
  function paintControls() {
    const { page, count, zoom, map } = session;
    dialog.classList.toggle("focused", session.focused);
    field.value = page;
    field.max = count;
    $("paper-total").textContent = "/ " + count;
    $("paper-prev").disabled = page <= 1;
    $("paper-next").disabled = page >= count;
    $("paper-bio").hidden = $("paper-text").hidden = !map[page - 1];
    $("paper-bio").setAttribute("aria-pressed", String(Boolean(bioSettings())));
    $("paper-minus").disabled = zoom === 1;
    $("paper-plus").disabled = zoom === zooms.at(-1);
    $("paper-fit").textContent = Math.round(zoom * 100) + "%";
    $("paper-fit").setAttribute("aria-label", $("paper-fit").textContent + " · Ajustar página completa");
    canvas.setAttribute("aria-label", "Página " + page + " de " + count);
  }

  function center() {
    return [(area.scrollLeft + area.clientWidth / 2) / Math.max(1, area.scrollWidth),
      (area.scrollTop + area.clientHeight / 2) / Math.max(1, area.scrollHeight)];
  }
  async function draw(focus = [0.5, 0]) {
    const ticket = ++sequence;
    clearTimeout(centerTap);
    clearTimeout(later);
    const { doc, page, zoom, focused } = session;
    paintControls();
    if (!doc) return;
    rendering?.cancel();
    status.textContent = focused ? "" : "Preparando página…";
    ink.reset();
    sheet.style.visibility = "hidden";
    sheet.style.transform = "";
    areaWidth = area.clientWidth;
    areaHeight = area.clientHeight;
    try {
      const pdfPage = await doc.getPage(page);
      if (ticket !== sequence) return;
      const base = pdfPage.getViewport({ scale: 1 });
      const gap = focused ? 4 : 8;
      const scale = Math.min((areaWidth - gap) / base.width, (areaHeight - gap) / base.height) * zoom;
      const width = base.width * scale;
      const height = base.height * scale;
      // Limit canvas memory even on high-DPI phones with very large posters.
      const ratio = Math.min(devicePixelRatio * (focused ? 1.2 : 1), 3, 4096 / Math.max(width, height), Math.sqrt(8000000 / (width * height)));
      const viewport = pdfPage.getViewport({ scale: scale * ratio });
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      canvas.style.width = width + "px";
      canvas.style.height = height + "px";
      // Allocate the resized backing store before PDF.js sets its transform.
      // Lazy allocation in WebKit can otherwise apply the Y flip twice.
      const canvasContext = canvas.getContext("2d", { willReadFrequently: true });
      canvasContext.getImageData(0, 0, 1, 1);
      const task = pdfPage.render({ canvas, canvasContext, viewport });
      rendering = task;
      await task.promise;
      if (ticket !== sequence) return;
      const current = session;
      if (current.guidePage !== page) {
        current.guidePage = page;
        // Bio and the pencil share one lazy text extraction for this page only.
        let text, guide, mask;
        const read = () => text ??= pdfPage.getTextContent();
        current.getGuide = current.map[page - 1]
          ? () => guide ??= read().then(content => textGuide(content, base)).catch(() => null)
          : null;
        current.getMask = bio => mask ??= read().then(content => prefixMask(content, base, bio)).catch(() => null);
      }
      const bio = bioSettings();
      if (bio && current.getGuide) {
        const mask = await current.getMask(bio);
        if (ticket !== sequence) return;
        try {
          if (mask) emphasizePage(canvasContext, mask, viewport.scale / base.scale);
        } catch { /* An unsupported text run must never hide the original sheet. */ }
      }
      await ink.load(current.id, page, current.getGuide);
      if (ticket !== sequence) return;
      if (focused && !ink.hasEdgeInk()) {
        sheet.style.transform = "scale(" + focusScale(canvasContext, area, width, height) + ")";
      }
      sheet.style.visibility = "";
      area.scrollTo(focus[0] * area.scrollWidth - area.clientWidth / 2, focus[1] * area.scrollHeight - area.clientHeight / 2);
      status.textContent = "";
      pdfPage.cleanup();
    } catch {
      if (ticket === sequence) status.textContent = "No se pudo dibujar la página. Prueba otra página o la vista de texto.";
    }
  }

  function turn(value) {
    if (!session) return;
    const page = clamp(Math.round(value) || session.page, session.count);
    if (page === session.page) return paintControls();
    session.page = page;
    session.changed = true;
    draw();
    save();
  }
  function zoom(value, focus = center()) {
    if (!session || !value) return;
    session.zoom = value;
    draw(focus);
    save();
  }
  function setFocus(on) {
    if (!session || !$("ink-tools").hidden) return;
    session.focused = on;
    session.zoom = 1;
    draw();
    (on ? area : $("paper-focus")).focus({ preventScroll: true });
    save();
  }
  function position() {
    if (!session) return null;
    const { page, zoom, map, anchor, count, changed } = session;
    const point = changed && map[page - 1] ? { ...map[page - 1], word: 0, start: false } : anchor;
    return { ...point, original: true, pdfPage: page, pdfFocus: session.focused, zoom, progress: page / count };
  }
  function close() {
    clearTimeout(centerTap);
    ink.close();
    sequence++;
    clearTimeout(later);
    rendering?.cancel();
    rendering = null;
    const old = session;
    session = null;
    dialog.close();
    dialog.classList.remove("focused");
    canvas.width = canvas.height = 0;
    old?.task?.destroy().catch(() => {});
  }
  function text() {
    if (!session) return;
    if (!session.map[session.page - 1]) return back();
    const { original, pdfPage, pdfFocus, zoom, progress, ...spot } = position();
    close();
    returnText(spot);
  }

  async function open(item, anchor) {
    const map = item.pageMap;
    const index = map.findLastIndex(p => p && (p.chapter < anchor.chapter ||
      (p.chapter === anchor.chapter && p.block <= anchor.block)));
    const page = clamp(anchor.pdfPage || index + 1, map.length);
    const active = { id: item.id, map, page, anchor, count: map.length, zoom: zooms.includes(anchor.zoom) ? anchor.zoom : 1 };
    active.focused = anchor.pdfFocus === true && active.zoom === 1;
    session = active;
    $("paper-title").textContent = item.title;
    status.textContent = "Abriendo PDF…";
    paintControls();
    dialog.showModal();
    if (active.focused) area.focus({ preventScroll: true });
    save();
    try {
      const bytes = item.pdfData || await pdfBytes(item.id);
      delete item.pdfData;
      if (active !== session) return;
      const task = await pdfTask(bytes);
      if (active !== session) return void task.destroy();
      active.task = task;
      const doc = await task.promise;
      if (active !== session) return;
      active.doc = doc;
      active.count = doc.numPages;
      active.page = clamp(active.page, doc.numPages);
      draw();
    } catch {
      if (active === session) status.textContent = "No se pudo abrir el original. Vuelve a abrir el archivo PDF desde la biblioteca.";
    }
  }

  $("paper-focus").onclick = () => setFocus(true);
  $("paper-exit").onclick = () => setFocus(false);
  $("paper-back").onclick = back;
  $("paper-bio").onclick = () => {
    toggleBio();
    draw(center());
  };
  $("paper-text").onclick = text;
  $("paper-prev").onclick = () => turn(session.page - 1);
  $("paper-next").onclick = () => turn(session.page + 1);
  $("paper-fit").onclick = () => zoom(1);
  $("paper-plus").onclick = () => zoom(zooms[zooms.indexOf(session.zoom) + 1]);
  $("paper-minus").onclick = () => zoom(zooms[zooms.indexOf(session.zoom) - 1]);
  field.onchange = () => turn(field.valueAsNumber);
  field.onfocus = () => field.select();
  field.onkeydown = event => { if (event.key === "Enter") field.blur(); };
  dialog.oncancel = event => {
    event.preventDefault();
    if (session?.focused) setFocus(false);
    else if (!$("ink-tools").hidden) $("ink-close").click();
    else text();
  };
  dialog.onkeydown = event => {
    if (event.target === field) return;
    if (["PageDown", "PageUp", "ArrowRight", "ArrowLeft"].includes(event.key)) {
      if (session.zoom > 1 && event.key.startsWith("Arrow")) return;
      event.preventDefault();
      turn(session.page + (["PageDown", "ArrowRight"].includes(event.key) ? 1 : -1));
    }
  };
  area.onclick = event => {
    if (!session || session.zoom !== 1 || !$("ink-tools").hidden || window.visualViewport?.scale > 1) return;
    const direction = tapDirection(area, event.clientX);
    clearTimeout(centerTap);
    if (direction) turn(session.page + direction);
    // Allow a second tap on the canvas to zoom without first hiding the controls.
    else if (event.detail <= 1) centerTap = setTimeout(() => setFocus(!session.focused), 280);
  };
  canvas.ondblclick = event => {
    clearTimeout(centerTap);
    if (!session || (session.zoom === 1 && tapDirection(area, event.clientX))) return;
    const rect = canvas.getBoundingClientRect();
    session.focused = false;
    zoom(session.zoom === 1 ? 3 : 1, [(event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height]);
  };
  let touch;
  area.addEventListener("touchstart", e => {
    touch = $("ink-tools").hidden && session.zoom === 1 && e.touches.length === 1 ? e.touches[0] : null;
  }, { passive: true });
  area.addEventListener("touchend", e => {
    if (!touch || window.visualViewport?.scale > 1) return;
    const dx = e.changedTouches[0].clientX - touch.clientX;
    const dy = e.changedTouches[0].clientY - touch.clientY;
    touch = null;
    if (Math.abs(dx) > Math.max(44, Math.abs(dy) * 1.5)) {
      event.preventDefault();
      turn(session.page + (dx < 0 ? 1 : -1));
    }
  }, { passive: false });
  new ResizeObserver(() => {
    clearTimeout(later);
    if (session?.doc && (areaWidth !== area.clientWidth || areaHeight !== area.clientHeight)) {
      later = setTimeout(() => { if (session?.doc) draw(center()); }, 100);
    }
  }).observe(area);
  return { open, position, close };
}

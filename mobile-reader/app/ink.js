import { strokes, addStroke, removeStroke } from "./library.js";

const pens = { red: "#e12834", blue: "#1461e6", green: "#008764", marker: "#ffde00", highlight: "#ffcf27" };
const $ = id => document.getElementById(id);
const whole = value => Number.isSafeInteger(value) && value >= 0;
const units = 10000;

export function checkedStroke({ book, page, created, id, pen, points }) {
  if (typeof book !== "string" || !book.startsWith("pdf:") || !whole(page) || !page || !whole(created) ||
      typeof id !== "string" || !/^[a-f0-9-]{36}$/u.test(id) || !Object.hasOwn(pens, pen) ||
      !Array.isArray(points) || !points.length || points.length % 2 !== 0 || points.length > 40000 ||
      !points.every(n => whole(n) && n <= units)) throw Error("Trazos no válidos.");
  if (pen === "highlight") {
    if (points.length % 4) throw Error("Subrayado incompleto.");
    for (let i = 0; i < points.length; i += 4) {
      if (points[i] >= points[i+2] || points[i+1] >= points[i+3]) throw Error("Subrayado no válido.");
    }
  }
  return { book, page, created, id, pen, points };
}

export function setupInk() {
  const layer = $("paper-ink");
  const tools = $("ink-tools");
  const undo = $("ink-undo");
  const snap = $("ink-highlight");
  const paths = new Map();
  let active, pen = "red", drawing, frame;
  function enable(on) {
    tools.hidden = !on;
    $("paper-heading").hidden = on;
    layer.classList.toggle("drawing", on);
    if (!on) finish();
    else if (active) prepareGuide(active);
  }
  $("ink-open").onclick = () => enable(true);
  $("ink-close").onclick = () => enable(false);
  for (const button of tools.querySelectorAll("[data-pen]")) {
    button.style.setProperty("--ink", pens[button.dataset.pen]);
    button.onclick = () => {
      pen = button.dataset.pen;
      for (const choice of tools.querySelectorAll("[data-pen]")) {
        choice.setAttribute("aria-pressed", String(choice === button));
      }
    };
  }
  function line(stroke) {
    if (stroke.pen === "highlight") {
      const band = document.createElementNS("http://www.w3.org/2000/svg", "path");
      band.setAttribute("fill", pens.highlight);
      band.setAttribute("opacity", ".55");
      layer.append(band);
      paths.set(stroke, band);
      update(stroke);
      return;
    }
    const path = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
    const marker = stroke.pen === "marker";
    path.setAttribute("stroke", pens[stroke.pen]);
    path.setAttribute("stroke-width", marker ? "320" : "46");
    if (marker) path.setAttribute("opacity", ".47");
    layer.append(path);
    paths.set(stroke, path);
    update(stroke);
  }
  function update(stroke) {
    const points = stroke.points;
    if (stroke.pen === "highlight") {
      let d = "";
      for (let i = 0; i < points.length; i += 4) {
        d += `M${points[i]} ${points[i+1]}H${points[i+2]}V${points[i+3]}H${points[i]}Z`;
      }
      paths.get(stroke).setAttribute("d", d);
      return;
    }
    paths.get(stroke).setAttribute("points", (points.length === 2 ? points.concat(points) : points).join(" "));
  }
  const coordinate = n => Math.round(units * Math.max(0, Math.min(1, n)));
  function point(event) {
    const { points } = drawing.stroke;
    const rect = drawing.rect;
    const x = coordinate((event.clientX - rect.left) / rect.width);
    const y = coordinate((event.clientY - rect.top) / rect.height);
    if (drawing.stroke.pen === "highlight") {
      const hit = active.guide?.hit(x, y, drawing.start);
      if (!hit) return;
      drawing.start ??= hit;
      drawing.stroke.points = active.guide.bands(drawing.start, hit);
      return;
    }
    if (points.length < 40000 && (points.at(-2) !== x || points.at(-1) !== y)) points.push(x, y);
  }
  function finish() {
    if (!drawing) return;
    cancelAnimationFrame(frame);
    frame = null;
    const { stroke } = drawing;
    drawing = null;
    if (!stroke.points.length) {
      paths.get(stroke)?.remove();
      paths.delete(stroke);
      undo.disabled = !paths.size;
      return;
    }
    update(stroke);
    undo.disabled = false;
    addStroke(stroke).catch(() => {
      if (paths.has(stroke)) $("paper-status").textContent = "No se pudo guardar el trazo. Comprueba el espacio disponible.";
    });
  }
  layer.onpointerdown = event => {
    if (tools.hidden || !active?.ready || drawing || event.button !== 0 || !event.isPrimary) return;
    if (pen === "highlight" && !active.guide) return;
    event.preventDefault();
    layer.setPointerCapture(event.pointerId);
    const stroke = { book: active.id, page: active.page, created: Date.now(), id: crypto.randomUUID(), pen, points: [] };
    drawing = { stroke, pointer: event.pointerId, rect: layer.getBoundingClientRect() };
    point(event);
    if (pen === "highlight" && !stroke.points.length) {
      drawing = null;
      return;
    }
    line(stroke);
    undo.disabled = true;
  };
  layer.onpointermove = event => {
    if (event.pointerId !== drawing?.pointer) return;
    point(event);
    frame ??= requestAnimationFrame(() => { frame = null; update(drawing.stroke); });
  };
  layer.onpointerup = event => {
    if (event.pointerId !== drawing?.pointer) return;
    point(event);
    finish();
  };
  layer.onlostpointercapture = layer.onpointercancel = event => {
    if (event.pointerId === drawing?.pointer) finish();
  };
  undo.onclick = async () => {
    const stroke = Array.from(paths.keys()).at(-1);
    if (!stroke || drawing) return;
    undo.disabled = true;
    try {
      await removeStroke(stroke);
      paths.get(stroke)?.remove();
      paths.delete(stroke);
    } catch { $("paper-status").textContent = "No se pudo deshacer el trazo."; }
    undo.disabled = !paths.size;
  };
  function reset() {
    finish();
    snap.disabled = true;
    active = null;
    paths.clear();
    layer.replaceChildren();
    undo.disabled = true;
  }
  async function prepareGuide(target) {
    const guide = await target.getGuide?.();
    if (active !== target) return;
    target.guide = guide;
    snap.disabled = !guide;
    snap.setAttribute("aria-pressed", String(Boolean(guide) && pen === "highlight"));
    snap.title = guide ? "Arrastra sobre las palabras para subrayar" : "Esta página no tiene líneas de texto detectables";
  }
  async function load(id, page, getGuide) {
    reset();
    const target = { id, page, getGuide };
    active = target;
    if (!tools.hidden) prepareGuide(target);
    const lines = await strokes(id, page);
    if (active !== target) return;
    for (const stroke of lines) line(stroke);
    target.ready = true;
    undo.disabled = !paths.size;
  }
  // The focus view may remove up to 10% of blank paper. Keep the whole
  // sheet if any stroke intersects that border, including the marker radius.
  function hasEdgeInk() {
    for (const { points } of paths.keys()) {
      if (points.some(n => n < 1200 || n > 8800)) return true;
    }
    return false;
  }
  return { load, reset, hasEdgeInk, close() { enable(false); reset(); } };
}

import { strokes, addStroke, removeStroke } from "./library.js";

const pens = { red: "#e12834", blue: "#1461e6", green: "#008764", marker: "#ffde00" };
const $ = id => document.getElementById(id);
const whole = value => Number.isSafeInteger(value) && value >= 0;
const units = 10000;

export function checkedStroke({ book, page, created, id, pen, points }) {
  if (typeof book !== "string" || !book.startsWith("pdf:") || !whole(page) || !page || !whole(created) ||
      typeof id !== "string" || !/^[a-f0-9-]{36}$/u.test(id) || !Object.hasOwn(pens, pen) ||
      !Array.isArray(points) || !points.length || points.length % 2 !== 0 || points.length > 40000 ||
      !points.every(n => whole(n) && n <= units)) throw Error("Trazos no válidos.");
  return { book, page, created, id, pen, points };
}

export function setupInk() {
  const layer = $("paper-ink");
  const tools = $("ink-tools");
  const undo = $("ink-undo");
  const paths = new Map();
  let active, pen = "red", drawing, frame;
  function enable(on) {
    tools.hidden = !on;
    $("paper-heading").hidden = on;
    layer.classList.toggle("drawing", on);
    if (!on) finish();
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
    paths.get(stroke).setAttribute("points", (points.length === 2 ? points.concat(points) : points).join(" "));
  }
  const coordinate = n => Math.round(units * Math.max(0, Math.min(1, n)));
  function point(event) {
    const { points } = drawing.stroke;
    const rect = drawing.rect;
    const x = coordinate((event.clientX - rect.left) / rect.width);
    const y = coordinate((event.clientY - rect.top) / rect.height);
    if (points.length < 40000 && (points.at(-2) !== x || points.at(-1) !== y)) points.push(x, y);
  }
  function finish() {
    if (!drawing) return;
    cancelAnimationFrame(frame);
    frame = null;
    const { stroke } = drawing;
    drawing = null;
    update(stroke);
    undo.disabled = false;
    addStroke(stroke).catch(() => {
      if (paths.has(stroke)) $("paper-status").textContent = "No se pudo guardar el trazo. Comprueba el espacio disponible.";
    });
  }
  layer.onpointerdown = event => {
    if (tools.hidden || !active?.ready || drawing || event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    layer.setPointerCapture(event.pointerId);
    const stroke = { book: active.id, page: active.page, created: Date.now(), id: crypto.randomUUID(), pen, points: [] };
    drawing = { stroke, pointer: event.pointerId, rect: layer.getBoundingClientRect() };
    point(event);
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
    active = null;
    paths.clear();
    layer.replaceChildren();
    undo.disabled = true;
  }
  async function load(id, page) {
    reset();
    const target = { id, page };
    active = target;
    const lines = await strokes(id, page);
    if (active !== target) return;
    for (const stroke of lines) line(stroke);
    target.ready = true;
    undo.disabled = !paths.size;
  }
  return { load, reset, close() { enable(false); reset(); } };
}

import { setupGoals } from "./goals.js";

// Device-local daily totals only. Never store titles, book IDs or text.
const monthKey = date => "md-reader-stats-" + date.getFullYear() + "-" + (date.getMonth() + 1);
const empty = () => ({ words: 0, seconds: 0, quick: 0 });
let batch = null;

function load(key) {
  try {
    const data = JSON.parse(localStorage.getItem(key));
    if (data && typeof data === "object" && !Array.isArray(data)) return data;
  } catch { /* No persistent storage. */ }
  return {};
}

export function flushStats() {
  if (!batch) return;
  const { key, day, words, seconds, quick } = batch;
  const days = load(key);
  const entry = days[day] ?? empty();
  entry.words += words;
  entry.seconds += seconds;
  entry.quick += quick;
  days[day] = entry;
  try { localStorage.setItem(key, JSON.stringify(days)); } catch { /* Reading still works. */ }
  batch = null;
}

export function recordReading(words, seconds, quick = false) {
  if (document.hidden || !Number.isFinite(words + seconds) || words <= 0 || seconds <= 0) return;
  const date = new Date();
  const key = monthKey(date);
  const day = date.getDate();
  if (batch && (batch.day !== day || batch.key !== key)) flushStats();
  batch ??= { key, day, ...empty() };
  batch.words += words;
  batch.seconds += seconds;
  if (quick) batch.quick += words;
  if (!quick || batch.words >= 25) flushStats();
}

// Only completed playback intervals count, never jumps on the progress slider.
export function quickWord(ms) {
  if (ms < 5000) recordReading(1, ms / 1000, true);
}

function duration(seconds) {
  if (seconds < 60) return (seconds ? Math.max(1, Math.floor(seconds)) : 0) + " s";
  const minutes = Math.floor(seconds / 60);
  return (minutes >= 60 ? Math.floor(minutes / 60) + " h " : "") + minutes % 60 + " min";
}

export function setupStats() {
  const $ = id => document.getElementById(id);
  const label = new Intl.DateTimeFormat("es", { year: "numeric", month: "long" });
  const count = new Intl.NumberFormat("es");
  let month;
  const showGoals = setupGoals(monthKey, duration);
  function show(date) {
    month = new Date(date.getFullYear(), date.getMonth(), 1);
    const length = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    const days = load(monthKey(month));
    const entries = Array.from({ length }, (_, i) => days[i + 1] ?? empty());
    showGoals(month, entries);
    const total = entries.reduce((sum, day) => ({
      seconds: sum.seconds + day.seconds,
      words: sum.words + day.words,
      quick: sum.quick + day.quick
    }), empty());
    $("month-name").textContent = label.format(month);
    $("month-next").disabled = monthKey(month) === monthKey(new Date());
    $("month-end").textContent = length;
    $("stats-time").textContent = duration(total.seconds);
    $("stats-words").textContent = count.format(total.words);
    $("stats-rate").textContent = total.seconds ? count.format(Math.round(total.words * 60 / total.seconds)) : "—";
    $("stats-days").textContent = entries.filter(d => d.words).length;
    $("stats-quick").textContent = total.words
      ? count.format(total.words - total.quick) + " palabras en páginas · " + count.format(total.quick) + " en Quick Read"
      : "Aún no hay lecturas registradas este mes.";
    const chart = $("stats-chart");
    const peak = Math.max(...entries.map(d => d.seconds));
    const detail = [];
    chart.replaceChildren(...entries.map(({ seconds }, i) => {
      const bar = document.createElement("span");
      if (seconds) {
        bar.className = "read";
        bar.style.height = (seconds * 100 / peak) + "%";
        bar.title = "Día " + (i + 1) + ", " + duration(seconds);
        detail.push(bar.title);
      }
      return bar;
    }));
    chart.setAttribute("aria-label", detail.join(". ") || "Sin actividad");
  }
  function selectGoals(active) {
    $("goals-panel").hidden = !active;
    $("totals-panel").hidden = active;
    $("show-goals").setAttribute("aria-pressed", String(active));
    $("show-totals").setAttribute("aria-pressed", String(!active));
  }
  $("show-goals").onclick = () => selectGoals(true);
  $("show-totals").onclick = () => selectGoals(false);
  $("month-prev").onclick = () => show(new Date(month.getFullYear(), month.getMonth() - 1, 1));
  $("month-next").onclick = () => show(new Date(month.getFullYear(), month.getMonth() + 1, 1));
  $("stats-open").onclick = () => {
    flushStats();
    selectGoals(false);
    show(new Date());
    $("stats").showModal();
  };
}

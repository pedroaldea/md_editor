import { list } from "./library.js";

const $ = id => document.getElementById(id);
export const goalsKey = "md-reader-goals";
const finishedKey = month => month.replace("stats-", "finished-");
const defaults = { minutes: 20, books: 2 };
const get = (key, fallback) => JSON.parse(localStorage.getItem(key) || "null") || fallback;
const titleKey = async id => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(id));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
};

// Use local civil dates, including when a DST transition changes the day's length.
function streak(today, monthKey) {
  const day = new Date(today);
  let length = 0;
  let key;
  let days;
  for (;;) {
    if (monthKey(day) !== key) {
      key = monthKey(day);
      days = get(key, {});
    }
    if (days[day.getDate()]?.seconds > 0) length++;
    else if (day.getDate() !== today.getDate() || length) break;
    day.setDate(day.getDate() - 1);
  }
  return length;
}

export function setupGoals(monthKey, duration) {
  let key, targets, finished, month, entries;
  const formatter = new Intl.DateTimeFormat("es", { day: "numeric", month: "long" });
  function details(index) {
    const date = new Date(month.getFullYear(), month.getMonth(), index + 1);
    const { seconds, words } = entries[index];
    return formatter.format(date) + " · " + duration(seconds) + " · " + words + " palabras";
  }
  function draw() {
    const now = new Date();
    const today = get(monthKey(now), {})[now.getDate()]?.seconds || 0;
    const run = streak(now, monthKey);
    $("streak").textContent = run + (run === 1 ? " día seguido" : " días seguidos");
    $("today-label").textContent = duration(today) + " / " + targets.minutes + " min";
    $("today-meter").max = targets.minutes * 60;
    $("today-meter").value = today;
    $("books-label").textContent = finished.length + " / " + targets.books;
    $("books-meter").max = targets.books;
    $("books-meter").value = finished.length;
    $("day-info").textContent = "Selecciona un día para ver tu actividad.";
    $("calendar").replaceChildren(...entries.map(({ seconds }, i) => {
      const cell = document.createElement("button");
      cell.type = "button";
      cell.textContent = i + 1;
      cell.setAttribute("aria-label", details(i));
      if (i === 0) cell.style.gridColumnStart = (month.getDay() + 6) % 7 + 1;
      if (seconds > 0) cell.dataset.level = Math.min(4, 1 + Math.floor(seconds * 3 / (targets.minutes * 60)));
      if (monthKey(now) === monthKey(month) && now.getDate() === i + 1) cell.setAttribute("aria-current", "date");
      cell.onclick = () => {
        $("day-info").textContent = details(i);
        $("calendar").querySelector(".picked")?.classList.remove("picked");
        cell.classList.add("picked");
      };
      return cell;
    }));
  }
  $("targets-form").onsubmit = event => {
    event.preventDefault();
    const next = { minutes: $("target-minutes").valueAsNumber, books: $("target-books").valueAsNumber };
    try {
      localStorage.setItem(goalsKey, JSON.stringify(next));
      targets = next;
      $("targets").open = false;
      draw();
    } catch { $("goal-status").textContent = "No hay espacio para guardar los objetivos."; }
  };
  let sequence = 0;
  async function titles() {
    const version = ++sequence;
    $("finished-list").replaceChildren();
    try {
      const items = await list();
      const labels = await Promise.all(items.map(async item => {
        const id = await titleKey(item.id);
        const label = document.createElement("label");
        const box = document.createElement("input");
        box.type = "checkbox";
        box.checked = finished.includes(id);
        box.onchange = () => {
          const latest = get(key, []);
          const next = latest.filter(value => value !== id);
          if (box.checked) next.push(id);
          try {
            localStorage.setItem(key, JSON.stringify(next));
            finished = next;
            draw();
          } catch {
            box.checked = !box.checked;
            $("goal-status").textContent = "No hay espacio para guardar el cambio.";
          }
        };
        label.append(box, item.title);
        return label;
      }));
      if (version === sequence) $("finished-list").replaceChildren(...(labels.length ? labels : ["Tu biblioteca está vacía."]));
    } catch { $("goal-status").textContent = "No se pudo leer la biblioteca."; }
  }
  $("finished").ontoggle = () => { if ($("finished").open) titles(); };
  return (selected, days) => {
    month = selected;
    entries = days;
    targets = get(goalsKey, defaults);
    key = finishedKey(monthKey(month));
    finished = get(key, []);
    $("target-minutes").value = targets.minutes;
    $("target-books").value = targets.books;
    $("goal-status").textContent = "";
    $("finished").open = false;
    $("targets").open = false;
    draw();
  };
}

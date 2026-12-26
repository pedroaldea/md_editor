import { recordReading } from "./stats.js";

// A single local average, independent of Quick Read WPM and the books read.
const KEY = "md-reader-pace";
const defaults = { rate: 220, samples: 0 };
function load() {
  try {
    const data = JSON.parse(localStorage.getItem(KEY));
    if (Number.isInteger(data?.samples) && data.samples > 0 && data.rate >= 60 && data.rate <= 650) return data;
  } catch { /* Use the initial estimate. */ }
  return defaults;
}
let pace = load();
export function reloadPace() { pace = load(); }
let since = null;

export function resetClock() {
  since = document.hidden || document.querySelector("dialog[open]") ? null : performance.now();
}

export function recordTurn(words) {
  if (since === null) return;
  const seconds = (performance.now() - since) / 1000;
  const rate = words * 60 / seconds;
  if (words < 15 || seconds < 5 || seconds > 240 || rate < 60 || rate > 650) return;
  recordReading(words, seconds);
  const weight = 1 / Math.min(8, pace.samples + 2);
  pace = { rate: pace.rate + weight * (rate - pace.rate), samples: pace.samples + 1 };
  try { localStorage.setItem(KEY, JSON.stringify(pace)); } catch { /* Session only. */ }
}

export function chapterClock(blocks) {
  const sums = [0];
  for (const block of blocks) {
    const count = block.textContent.split(/\s+/u).filter(word => /[\p{L}\p{N}]/u.test(word)).length;
    sums.push(sums.at(-1) + count);
  }
  const total = sums.at(-1);
  const at = (pos) => (sums[pos.block] ?? total) + (pos.word || 0);
  return {
    at, total,
    label(position, fraction) {
      if (!total) return "";
      const left = position ? total - at(position) : total * (1 - fraction);
      return left < pace.rate ? "<1 min" : Math.ceil(left / pace.rate) + " min";
    }
  };
}

// Use the visible page's coordinate system (crop box and PDF rotation included).
// Never put the text itself in an annotation or its backup.
const units = 10000;
const normalized = n => Math.min(units, Math.max(0, Math.round(n * units)));
const clamp = (n, low, high) => Math.min(high, Math.max(low, n));

function wordsOnPage({ items, styles }, viewport) {
  const ctx = document.createElement("canvas").getContext("2d");
  const words = [];
  for (const item of items) {
    if (!item.str?.trim() || !item.width) continue;
    const [a, b, , , x, y] = item.transform;
    const [left, baseline] = viewport.convertToViewportPoint(x, y);
    const [end, bottom] = viewport.convertToViewportPoint(x + a, y + b);
    // Ignore rotated axis labels and vertical runs instead of painting through a chart.
    if (end <= left || Math.abs(bottom - baseline) > .08 * (end - left)) continue;
    const height = item.height * viewport.scale;
    if (!height) continue;
    const style = styles[item.fontName];
    const top = baseline - height * clamp(style?.ascent || .8, .65, .95);
    // A PDF.js run may contain anything from one glyph to a whole row.
    // Measure the advances, then fit them to the run's actual width.
    ctx.font = "100px " + (style?.fontFamily || "sans-serif");
    const parts = item.str.match(/\s+|\S+/gu);
    const advances = parts.map(part => ctx.measureText(part).width);
    const ratio = item.width * viewport.scale / (advances.reduce((a,b) => a + b, 0) || 1);
    let cursor = left;
    if (item.dir === "rtl") { parts.reverse(); advances.reverse(); }
    for (let i = 0; i < parts.length; i++) {
      const right = cursor + advances[i] * ratio;
      if (parts[i].trim() && right > cursor) words.push({ left: cursor, right, baseline, top, height });
      cursor = right;
    }
  }
  return words;
}

function rowsOf(words) {
  const rows = [];
  for (const word of words.sort((a,b) => a.baseline - b.baseline)) {
    let row = rows.at(-1);
    if (!row || word.baseline - row.baseline > .32 * word.height) {
      row = { baseline: word.baseline, words: [] };
      rows.push(row);
    }
    row.words.push(word);
  }
  const lines = [];
  for (const row of rows) {
    let line;
    for (const word of row.words.sort((a,b) => a.left - b.left)) {
      if (!line || word.left - line.right > 1.35 * word.height) {
        line = { ...word, words: [], index: lines.length };
        lines.push(line);
      }
      const previous = line.words.at(-1);
      if (previous && word.left - previous.right < .09 * word.height) {
        previous.right = Math.max(previous.right, word.right);
      } else line.words.push(word);
      line.right = Math.max(line.right, word.right);
      line.top = Math.min(line.top, word.top);
      line.height = Math.max(line.height, word.height);
    }
  }
  return lines;
}

export function textGuide(content, viewport) {
  const { width, height } = viewport;
  const lines = rowsOf(wordsOnPage(content, viewport));
  if (!lines.length) return null;
  function hit(x, y, start) {
    x *= width / units;
    y *= height / units;
    let best, distance = Infinity;
    for (const line of lines) {
      const dx = x - clamp(x, line.left, line.right);
      const dy = y - line.top - line.height / 2;
      if (Math.abs(dy) > line.height || (!start && Math.abs(dx) > line.height)) continue;
      // Lock a gesture to its starting column, even across a narrow gutter.
      if (start && (line.left >= start.line.right || line.right <= start.line.left)) continue;
      const score = Math.hypot(dx, dy * 2);
      if (score < distance) {
        best = line;
        distance = score;
      }
    }
    if (!best) return null;
    const words = best.words;
    let index = 0;
    while (index + 1 < words.length && x > (words[index].right + words[index + 1].left) / 2) index++;
    return { line: best, index };
  }

  function bands(start, end) {
    const points = [];
    const [first, last] = start.line.index <= end.line.index ? [start, end] : [end, start];
    for (let i = first.line.index; i <= last.line.index; i++) {
      const line = lines[i];
      if (line.left >= start.line.right || line.right <= start.line.left) continue;
      let left = line === first.line ? first.index : 0;
      let right = line === last.line ? last.index : line.words.length - 1;
      if (left > right) [left, right] = [right, left];
      const x1 = normalized((line.words[left].left - line.height * .06) / width);
      const x2 = normalized((line.words[right].right + line.height * .06) / width);
      const y1 = normalized(line.top / height);
      const y2 = normalized((line.top + line.height * 1.04) / height);
      if (x2 > x1 && y2 > y1) points.push(x1, y1, x2, y2);
      if (points.length >= 40000) break;
    }
    return points;
  }
  return { hit, bands };
}

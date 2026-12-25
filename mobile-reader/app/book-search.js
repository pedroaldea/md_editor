import { leafBlocks } from "./position.js";
import { cleanHtml } from "./sources.js";

// Match literal phrases, ignoring case, vowel accents and runs of whitespace.
// Keep native UTF-16 offsets so combining marks and inline tags don't shift a hit.
export function phrasePattern(input) {
  const vowels = { a: "[aá]", e: "[eé]", i: "[ií]", o: "[oó]", u: "[uúü]" };
  const letters = input.trim().toLowerCase().normalize("NFD")
    .replace(/[\u0301\u0308]/gu, "").normalize("NFC").replace(/\s+/gu, " ");
  const pattern = Array.from(letters, ch => {
    if (ch === " ") return "\\s+";
    if (ch === "ñ") return "(?:ñ|n\\u0303)";
    if (ch === "n") return "n(?!\\u0303)";
    if (vowels[ch]) return vowels[ch] + "[\\u0301\\u0308]?";
    return ch.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  }).join("");
  return pattern ? new RegExp(pattern, "giu") : null;
}

export const pageSize = 24;

// Collect one screenful and a cursor, never a DOM or a full index of the book.
export async function searchBook(chapters, query, cursor, signal) {
  const pattern = phrasePattern(query);
  const hits = [];
  if (!pattern) return { hits };
  let lastYield = performance.now();
  for (let chapter = cursor.chapter; chapter < chapters.length; chapter++) {
    if (performance.now() - lastYield > 10) {
      await new Promise(resolve => setTimeout(resolve, 0));
      lastYield = performance.now();
    }
    if (signal.aborted) return null;
    const container = document.createElement("div");
    container.innerHTML = cleanHtml(chapters[chapter].html);
    const blocks = leafBlocks(container).map(block => block.textContent);
    const text = blocks.join(" ");
    let index = 0;
    let base = 0;
    const point = offset => {
      while (index < blocks.length - 1 && base + blocks[index].length <= offset) {
        base += blocks[index++].length + 1;
      }
      return { block: index, offset: offset - base };
    };
    pattern.lastIndex = chapter === cursor.chapter ? cursor.offset : 0;
    for (let match; (match = pattern.exec(text));) {
      if (hits.length === pageSize) return { hits, next: { chapter, offset: match.index } };
      const start = point(match.index);
      const end = point(pattern.lastIndex - 1);
      end.offset++;
      hits.push({
        chapter, start, end, match: match[0],
        before: (match.index > 50 ? "…" : "") + text.slice(Math.max(0, match.index - 50), match.index),
        after: text.slice(pattern.lastIndex, pattern.lastIndex + 62) + (text.length > pattern.lastIndex + 62 ? "…" : "")
      });
    }
  }
  return { hits };
}

function boundary(block, offset, end) {
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (offset < node.length || (end && offset === node.length)) return [node, offset];
    offset -= node.length;
  }
}

export function hitRange(blocks, hit) {
  const first = blocks[hit.start.block];
  const last = blocks[hit.end.block];
  if (!first || !last) return null;
  const start = boundary(first, hit.start.offset, false);
  const end = boundary(last, hit.end.offset, true);
  if (!start || !end) return null;
  const range = new Range();
  range.setStart(...start);
  range.setEnd(...end);
  return range;
}

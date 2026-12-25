// Store a token within a leaf block, never a pixel offset in the whole page.
// A bionic word may span several text nodes, including inside inline markup.
const core = globalThis.MdReaderCore;
const BLOCK = "p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, dd, dt, figcaption, td, th";

export const leafBlocks = (container) =>
  Array.from(container.querySelectorAll(BLOCK)).filter((element) => !element.querySelector(BLOCK));

export function wordRects(block) {
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  const nodes = [];
  let offset = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    nodes.push({ node, offset });
    offset += node.length;
  }
  const starts = [];
  let index = 0;
  const text = block.textContent;
  for (const token of core.tokenize(text)) {
    index = text.indexOf(token.text, index);
    starts.push({ start: index, end: index + token.text.length });
    index += token.text.length;
  }
  const range = (word) => {
    const { start, end } = starts[word];
    const first = nodes.find((entry) => entry.offset + entry.node.length > start);
    const last = nodes.find((entry) => entry.offset + entry.node.length >= end);
    const result = document.createRange();
    result.setStart(first.node, start - first.offset);
    result.setEnd(last.node, end - last.offset);
    return result;
  };
  return { range, count: starts.length };
}

export function capture(blocks, top) {
  if (scrollY <= 1 || !blocks.length) return { block: 0, word: 0, start: true };
  const block = blocks.findIndex((element) => element.getBoundingClientRect().bottom > top + 4);
  if (block < 0) return { block: blocks.length - 1, word: 0 };
  const { range, count } = wordRects(blocks[block]);
  let low = 0;
  let high = count - 1;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (range(mid).getBoundingClientRect().bottom <= top + 4) low = mid + 1;
    else high = mid;
  }
  return { block, word: low };
}

export function restore(blocks, position, top) {
  const block = blocks[position.block];
  if (!block || position.start || (!position.block && !position.word && position.start === undefined)) {
    window.scrollTo(0, 0);
    return;
  }
  const { range, count } = wordRects(block);
  const target = count && range(Math.min(position.word || 0, count - 1));
  const y = (target || block).getBoundingClientRect().top;
  if (position.quick && target && globalThis.Highlight && CSS.highlights) {
    CSS.highlights.set("resume", new Highlight(target));
  }
  if (position.word) window.scrollBy(0, y - top - 8);
  else window.scrollBy(0, block.getBoundingClientRect().top - top - 2);
}

// Approximate weights without building DOM trees for the entire library.
// Stored chapters have already been cleaned. Ignore tags and entity syntax.
export function chapterWeights(chapters) {
  const offsets = [0];
  for (const { html } of chapters) {
    const text = html.replace(/<[^>]*>/gu, " ").replace(/&[^;\s]{1,16};/gu, "x");
    const length = text.replace(/\s/gu, "").length;
    offsets.push(offsets.at(-1) + Math.max(1, length));
  }
  return (chapter, within) => {
    const weight = offsets[chapter + 1] - offsets[chapter];
    return (offsets[chapter] + weight * within) / offsets.at(-1);
  };
}

// Load the visible chapter immediately. The player requests subsequent
// chapters between frames, preserving the seek range and paragraph pauses.
export function quickSession(item, chapter, blocks, position, cleanHtml) {
  const map = [];
  let total = 0;
  let next = chapter;
  const read = () => {
    const tokens = [];
    while (!tokens.length && next < item.chapters.length) {
      const i = next++;
      if (i > chapter) {
        const holder = document.createElement("div");
        holder.innerHTML = cleanHtml(item.chapters[i].html);
        blocks = leafBlocks(holder);
      }
      for (let j = i === chapter ? position.block : 0; j < blocks.length; j++) {
        const words = core.tokenize(blocks[j].textContent);
        if (!words.length) continue;
        map.push({ chapter: i, block: j, start: total, size: words.length, blocks: blocks.length });
        words[0].paragraphStart = total > 0;
        total += words.length;
        for (const word of words) tokens.push(word);
      }
    }
    return tokens;
  };
  const locate = (index) => {
    const entry = map.findLast((part) => part.start <= index);
    if (!entry) return null;
    const word = index - entry.start;
    const within = (entry.block + word / entry.size) / entry.blocks;
    return { chapter: entry.chapter, block: entry.block, word, within, quick: true };
  };
  return { tokens: read(), startIndex: position.word || 0, locate, read };
}

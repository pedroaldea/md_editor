import { wordRects } from "./position.js";

// Side taps include margins. Keep the middle clear for controls and PDF zoom.
export function tapDirection(surface, clientX) {
  const { left, width } = surface.getBoundingClientRect();
  const x = (clientX - left) / width;
  return x < .3 ? -1 : x > .65 ? 1 : 0;
}

// CSS handles line breaking, including paragraphs that span many columns.
// Use the actual fractional column pitch, even after a viewport resize.
export function layoutPages(content, spread) {
  const step = spread ? 2 : 1;
  content.parentElement.classList.toggle("spread", spread);
  const height = content.parentElement.clientHeight;
  content.style.setProperty("--leaf-height", Math.max(1, height - 2) + "px");
  const width = content.getBoundingClientRect().width;
  const gap = parseFloat(getComputedStyle(content).columnGap);
  const pitch = width + gap;
  const count = Math.max(1, Math.round((content.scrollWidth + gap) / pitch));
  const images = Array.from(content.querySelectorAll("img"));
  const column = (rect) => Math.floor((rect.left - content.getBoundingClientRect().left + gap / 2) / pitch);

  // A turn advances a whole spread. Keep the underlying word on either leaf.
  const first = (index) => index - index % step;
  function show(index) {
    index = first(index);
    content.style.setProperty("--offset", -index * pitch + "px");
    return index;
  }

  function restore(blocks, position) {
    const block = blocks[position.block];
    const image = images[position.image];
    if (image) return show(column(image.getBoundingClientRect()));
    // A brand new item can start with a full-page image before its first text block.
    if (position.start || !block || (!position.block && !position.word && !position.quick && position.start === undefined)) {
      return show(0);
    }
    const words = wordRects(block);
    const range = words.count && words.range(Math.min(position.word || 0, words.count - 1));
    if (range && position.quick && globalThis.Highlight && CSS.highlights) {
      CSS.highlights.set("resume", new Highlight(range));
    }
    const rect = (range || block).getClientRects()[0];
    return show(rect ? Math.max(0, Math.min(count - 1, column(rect))) : 0);
  }

  function capture(blocks, page) {
    if (page === 0) return { block: 0, word: 0, start: true };
    const image = images.findIndex((img) => column(img.getBoundingClientRect()) === page);
    for (let block = 0; block < blocks.length; block++) {
      const rects = blocks[block].getClientRects();
      if (!rects.length || column(rects[rects.length - 1]) < page) continue;
      const { count, range } = wordRects(blocks[block]);
      if (!count) continue;
      let low = 0;
      let high = count;
      while (low < high) {
        const mid = Math.floor((low + high) / 2);
        const first = range(mid).getClientRects()[0];
        if (!first || column(first) < page) low = mid + 1;
        else high = mid;
      }
      if (low === count) continue;
      const rect = range(low).getClientRects()[0];
      const position = { block, word: low };
      if (image >= 0 && (column(rect) > page || images[image].getBoundingClientRect().top < rect.top)) {
        position.image = image;
      }
      return position;
    }
    return { block: blocks.length, word: 0, image };
  }

  return { count, step, first, restore, show, capture, column };
}

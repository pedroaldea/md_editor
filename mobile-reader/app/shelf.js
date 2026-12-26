import { thumbnail } from "./library.js";

const pending = new WeakMap();
let queue = Promise.resolve();
// Decode large EPUB artwork one book at a time, and only for visible tiles.
const visible = new IntersectionObserver(entries => {
  for (const { target, isIntersecting } of entries) {
    if (!isIntersecting) continue;
    visible.unobserve(target);
    queue = queue.then(async () => {
      if (!target.isConnected) return;
      const url = await thumbnail(pending.get(target));
      if (!target.isConnected || !url) return;
      const img = new Image();
      img.alt = "";
      img.src = url;
      target.replaceChildren(img);
    }).catch(() => { /* Keep the typographic cover. */ });
  }
}, { rootMargin: "120px" });

export function resetShelf() {
  visible.disconnect();
}

export function cover(item) {
  const tile = document.createElement("span");
  tile.className = "jacket";
  tile.setAttribute("aria-hidden", "true");
  let seed = 0;
  for (const letter of item.title) seed = (seed * 31 + letter.codePointAt(0)) >>> 0;
  tile.dataset.style = String(seed % 6);
  const title = document.createElement("span");
  const label = document.createElement("span");
  label.textContent = item.title;
  title.append(label);
  tile.append(title);
  if (item.hasArt && Number.isInteger(item.coverIndex)) {
    pending.set(tile, item);
    visible.observe(tile);
  }
  return tile;
}

export function shortcutInput({ search, hash }) {
  // A raw Shortcut URL has a second literal '?' before the first separator.
  // Keep nested '+', '&' and '#' intact. Never append a separate share message.
  const params = new URLSearchParams(search);
  if (/^\?url=https?:\/\/[^?&]+\?/iu.test(search) && !params.has("text")) {
    return search.slice("?url=".length) + hash;
  }
  const url = params.get("url")?.trim();
  const text = params.get("text")?.trim() || "";
  const value = url || text;
  // Only unwrap a second encoding when the protocol itself is still escaped.
  if (/^https?%3a%2f%2f/iu.test(value)) {
    try { return decodeURIComponent(value); } catch { return value; }
  }
  return value;
}

// Shortcuts, clipboard content and Web Share Target may include prose around
// the link. Do not decode a URL twice or discard a balanced path suffix.
export function sharedUrl(input) {
  const value = input.trim();
  let hit = value.match(/https?:\/\/[^\s<>"“”«»]+/iu)?.[0];
  if (!hit) return "";
  if (hit !== value) {
    hit = hit.replace(/[.,;:!?…’']+$/u, "");
    for (const [left, right] of [["(", ")"], ["[", "]"], ["{", "}"]]) {
      if (hit.endsWith(right) && hit.split(right).length > hit.split(left).length) hit = hit.slice(0, -1);
    }
  }
  return hit;
}

export function sourceLink(item) {
  if (!item || item.kind !== "article" && item.kind !== "pdf") return "";
  try {
    const url = new URL(item.source);
    return /^https?:$/u.test(url.protocol) && !url.username && !url.password ? url.href : "";
  } catch { return ""; }
}

export function setupShare(reading) {
  const $ = id => document.getElementById(id);
  $("paper-share").onclick = $("share-link").onclick = async () => {
    const item = reading();
    const url = sourceLink(item);
    if (!url) return;
    if (navigator.share) {
      try {
        await navigator.share({ title: item.title, url });
        return;
      } catch (error) {
        if (error.name === "AbortError" || reading() !== item) return;
      }
    }
    $("share-address").value = url;
    $("share-source").href = url;
    $("copy-source").textContent = "Copiar enlace";
    $("share-options").showModal();
  };
  $("copy-source").onclick = async () => {
    try {
      await navigator.clipboard.writeText($("share-address").value);
      $("copy-source").textContent = "Enlace copiado";
    } catch {
      $("share-address").focus();
      $("share-address").select();
      $("copy-source").textContent = "Copia el enlace seleccionado";
    }
  };
}

// A visual masthead outside the text index. Preserve offsets for existing
// article highlights, search results and the first word of Quick Read.
export function articleHeading(item, content) {
  if (item.kind !== "article" || !sourceLink(item)) return;
  if (content.querySelector("h1") || item.title.length > 180) return;
  const heading = document.createElement("div");
  heading.className = "article-heading";
  heading.role = "heading";
  heading.setAttribute("aria-level", "1");
  heading.setAttribute("aria-label", item.title);
  heading.dataset.title = item.title;
  heading.dataset.source = item.author || new URL(item.source).hostname.replace(/^www\./u, "");
  content.prepend(heading);
}

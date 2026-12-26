// Cloudflare Worker: serves the reader app and downloads articles for it.
// A web page cannot read other sites directly (CORS), so the app asks
// /api/fetch?url=… and this Worker returns the page's text. It only answers
// the app itself (Sec-Fetch-Site: same-origin). That header stops other web
// pages from using it, not scripts: it is a deterrent, not authentication.
// Workers cannot reach private networks; the host check and per-hop redirect
// check are a second line.

const MAX_BYTES = 6 * 1024 * 1024;
const TEXT_TYPES = /^(?:text\/(?:html|plain|markdown|x-markdown)|application\/(?:xhtml\+xml|xml))/iu;
const USER_AGENT =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const BLOCKED_HOSTS = /^(?:localhost|.*\.local|.*\.internal|0\.0\.0\.0|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|\[.*\])$/iu;

const MAX_REDIRECTS = 5;

/** http(s), no credentials, and not a local or private host (trailing dot ignored). */
export const isPublicWebUrl = (url) => {
  const host = url.hostname.toLowerCase().replace(/\.$/u, "");
  return /^https?:$/u.test(url.protocol) && !url.username && !url.password && Boolean(host) && !BLOCKED_HOSTS.test(host);
};

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });

/** Charset from the Content-Type header, else from a <meta> in the first bytes. */
export function detectCharset(contentType, head) {
  const fromHeader = /charset=["']?([\w-]+)/iu.exec(contentType || "");
  if (fromHeader) return fromHeader[1];
  const sniff = new TextDecoder("latin1").decode(head);
  const fromMeta = /<meta[^>]+charset=["']?([\w-]+)/iu.exec(sniff);
  return fromMeta ? fromMeta[1] : "utf-8";
}

const decode = (bytes, charset) => {
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
};

async function readLimited(response) {
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel();
      throw new Error("too-large");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export async function fetchArticle(request, fetcher = fetch) {
  if (request.method !== "GET") return json(405, { error: "Método no permitido." });
  if (request.headers.get("sec-fetch-site") !== "same-origin") {
    return json(403, { error: "Solo la app Md Reader puede usar este servicio." });
  }
  let target;
  try {
    target = new URL(new URL(request.url).searchParams.get("url") || "");
  } catch {
    return json(400, { error: "Ese enlace no parece una dirección web." });
  }
  if (!isPublicWebUrl(target)) {
    return json(400, { error: "Solo puedo abrir páginas web públicas (http o https)." });
  }

  // Redirects are followed by hand so every hop passes the same check.
  let response;
  for (let hop = 0; ; hop += 1) {
    try {
      response = await fetcher(target.href, {
        redirect: "manual",
        headers: {
          "user-agent": USER_AGENT,
          accept: "text/html,application/xhtml+xml,text/markdown;q=0.9,text/plain;q=0.8,*/*;q=0.5",
          "accept-language": "es-ES,es;q=0.9,en;q=0.8"
        }
      });
    } catch {
      return json(502, { error: "No he podido conectar con esa web." });
    }
    const location = response.status >= 300 && response.status < 400 ? response.headers.get("location") : null;
    if (!location) break;
    if (hop >= MAX_REDIRECTS) return json(502, { error: "Esa web redirige demasiadas veces." });
    try {
      target = new URL(location, target);
    } catch {
      return json(502, { error: "Esa web redirige a una dirección no válida." });
    }
    if (!isPublicWebUrl(target)) return json(400, { error: "Esa web redirige a una dirección que no es pública." });
  }
  if (!response.ok) {
    const hint = response.status === 401 || response.status === 403 ? " Puede que bloquee descargas automáticas: copia el texto y pégalo." : "";
    return json(502, { error: `La web respondió con un error (${response.status}).${hint}` });
  }
  const contentType = response.headers.get("content-type") || "text/html";
  const pdf = /^application\/pdf(?:;|$)/iu.test(contentType) &&
    request.headers.get("accept")?.includes("application/pdf");
  if (!pdf && !TEXT_TYPES.test(contentType)) {
    return json(415, { error: "Ese enlace no es una página de texto. Si es un PDF o un EPUB, descárgalo y ábrelo desde Archivos." });
  }
  let bytes;
  try {
    bytes = await readLimited(response);
  } catch {
    return json(413, { error: pdf ? "Este PDF supera 6 MiB. Descárgalo y ábrelo desde Archivos." : "La página es demasiado grande." });
  }
  // Only the updated reader opts into binary responses. Keep the same
  // public URL, redirect and download limits as an ordinary shared link.
  if (pdf) {
    return new Response(bytes, { headers: {
      "content-type": "application/pdf", "cache-control": "no-store",
      "content-disposition": "attachment", "x-content-type-options": "nosniff"
    } });
  }
  const charset = detectCharset(contentType, bytes.subarray(0, 4096));
  return json(200, { url: target.href, contentType, body: decode(bytes, charset) });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/fetch") return fetchArticle(request);
    return env.ASSETS.fetch(request);
  }
};

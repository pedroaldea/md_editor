import { beforeAll, describe, expect, it } from "vitest";
import * as marked from "marked";
import DOMPurify from "dompurify";

/* eslint-disable @typescript-eslint/no-explicit-any */
const g = globalThis as any;
let sources: any;
let worker: any;

beforeAll(async () => {
  g.marked = marked;
  g.DOMPurify = DOMPurify;
  await import("../../chrome-extension/content/core.js");
  await import("../../chrome-extension/content/bionic.js");
  await import("../../chrome-extension/content/quickread.js");
  await import("../../chrome-extension/content/reader.js");
  sources = await import("../../mobile-reader/app/sources.js");
  worker = await import("../../mobile-reader/worker/index.js");
});

describe("mobile reader sources", () => {
  it("keeps pasted paragraphs and escapes markup", () => {
    expect(sources.textToHtml("Uno\n\nDos <b>tres</b>\ncuatro")).toBe("<p>Uno</p>\n<p>Dos &lt;b&gt;tres&lt;/b&gt; cuatro</p>");
    expect(sources.textToHtml("Línea uno\nLínea dos")).toBe("<p>Línea uno</p>\n<p>Línea dos</p>");
  });

  it("removes scripts, images, styles and unsafe links", () => {
    const html = sources.cleanHtml(
      '<p style="color:red" onclick="x()">Hola <a href="javascript:alert(1)">aquí</a> y <a href="https://a.es">allí</a></p><img src="x" onerror="y()"><script>z()</script>'
    );
    expect(html).toBe('<p>Hola aquí y <a href="https://a.es" target="_blank" rel="noopener noreferrer">allí</a></p>');
  });

  it("splits long texts into chapters at paragraph edges, keeping every word", () => {
    const paragraph = "palabra ".repeat(500).trim();
    const html = Array.from({ length: 20 }, () => `<p>${paragraph}</p>`).join("");
    const chapters = sources.chapterize(html);
    expect(chapters.length).toBeGreaterThan(1);
    const total = chapters.map((chapter: any) => chapter.html.match(/palabra/gu).length).reduce((a: number, b: number) => a + b);
    expect(total).toBe(10000);
    expect(chapters[0].title).toBe("Parte 1");
  });

  it("rebuilds PDF paragraphs from line gaps and joins hyphenated words", () => {
    const line = (str: string, y: number) => ({ str, hasEOL: true, transform: [1, 0, 0, 12, 0, y], height: 12 });
    const paragraphs = sources.pageParagraphs([
      line("La lectura bió-", 700),
      line("nica ayuda.", 686),
      line("Sigue igual.", 672),
      line("Nuevo párrafo aquí.", 640)
    ]);
    expect(paragraphs).toEqual(["La lectura biónica ayuda. Sigue igual.", "Nuevo párrafo aquí."]);
  });

  it("turns a fetched page into a clean article without the ads", () => {
    const body = `<html><head><title>Mi artículo | Diario</title><meta property="og:site_name" content="Diario"></head><body>
      <nav>Menú Portada Deportes</nav>
      <article><h1>Mi artículo</h1>
        <p>${"Primer párrafo con bastante texto para que cuente como artículo real. ".repeat(4)}</p>
        <div class="ad-slot">Compra ya este producto</div>
        <p>${"Segundo párrafo, también largo, con más contenido de lectura. ".repeat(4)}</p>
      </article><footer>Aviso legal</footer></body></html>`;
    const item = sources.fromWebPage({ url: "https://diario.es/a", contentType: "text/html", body });
    expect(item.title).toBe("Mi artículo");
    expect(item.author).toBe("Diario");
    expect(item.chapters[0].html).toContain("Segundo párrafo");
    expect(item.chapters[0].html).not.toContain("Compra ya");
    expect(item.chapters[0].html).not.toContain("Menú Portada");
  });

  it("refuses pages with no readable article", () => {
    expect(() => sources.fromWebPage({ url: "https://x.es/", contentType: "text/html", body: "<p>Inicia sesión</p>" })).toThrow(/pégalo/u);
  });
});

describe("mobile reader worker", () => {
  const request = (url: string, site = "same-origin") =>
    new Request(`https://reader.example/api/fetch?url=${encodeURIComponent(url)}`, { headers: { "sec-fetch-site": site } });

  it("only answers the app itself", async () => {
    const response = await worker.fetchArticle(request("https://a.es", "cross-site"), async () => new Response("x"));
    expect(response.status).toBe(403);
  });

  it("refuses private hosts and non-web schemes", async () => {
    for (const url of ["http://localhost:8080/", "http://192.168.1.10/", "file:///etc/hosts", "http://10.0.0.1/", "http://[::1]/"]) {
      const response = await worker.fetchArticle(request(url), async () => new Response("x"));
      expect(response.status, url).toBe(400);
    }
  });

  it("refuses files that are not text pages", async () => {
    const response = await worker.fetchArticle(request("https://a.es/b.pdf"), async () =>
      new Response("%PDF", { headers: { "content-type": "application/pdf" } })
    );
    expect(response.status).toBe(415);
  });

  it("returns a PDF to an opted-in reader within the same 6 MiB limit", async () => {
    const req = request("https://a.es/report");
    req.headers.set("accept", "application/json, application/pdf");
    const headers = { "content-type": "application/pdf; version=1.7" };
    const response = await worker.fetchArticle(req, async () => new Response("%PDF-1.7", { headers }));
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.text()).toBe("%PDF-1.7");
    const large = await worker.fetchArticle(req, async () => new Response(new Uint8Array(6 * 1024 * 1024 + 1), { headers }));
    expect(large.status).toBe(413);
    expect((await large.json()).error).toMatch(/Archivos/);
  });

  it("decodes pages in their own charset", async () => {
    const latin1 = new Uint8Array([0x3c, 0x70, 0x3e, 0x63, 0x61, 0x6d, 0x69, 0xf3, 0x6e, 0x3c, 0x2f, 0x70, 0x3e]);
    const response = await worker.fetchArticle(request("https://a.es/"), async () =>
      new Response(latin1, { headers: { "content-type": "text/html; charset=iso-8859-1" } })
    );
    const data = await response.json();
    expect(response.status).toBe(200);
    expect(data.body).toBe("<p>camión</p>");
    expect(worker.detectCharset("text/html", new TextEncoder().encode('<meta charset="windows-1252">'))).toBe("windows-1252");
  });
});

describe("mobile reader paragraphs", () => {
  it("turns <br><br>-separated text into paragraphs and keeps single line breaks", () => {
    const html = sources.cleanHtml(
      "October 2024<br><br>I'm <b>usually</b> reluctant.<br>Second line.<br><br>\n<br>Another paragraph.<blockquote>Quote</blockquote>Tail text"
    );
    expect(html).toBe(
      "<p>October 2024</p><p>I'm <b>usually</b> reluctant.<br>Second line.</p><p>Another paragraph.</p><blockquote>Quote</blockquote><p>Tail text</p>"
    );
  });

  it("wraps loose text inside nested containers, leaving real paragraphs alone", () => {
    const html = sources.cleanHtml("<div>Suelto<p>Ya es párrafo</p><section>Otro suelto</section></div>");
    expect(html).toBe("<div><p>Suelto</p><p>Ya es párrafo</p><section><p>Otro suelto</p></section></div>");
  });
});

describe("mobile reader worker redirects", () => {
  const request = (url: string) =>
    new Request(`https://reader.example/api/fetch?url=${encodeURIComponent(url)}`, { headers: { "sec-fetch-site": "same-origin" } });

  it("re-checks every redirect hop and refuses ones that lead to private hosts", async () => {
    const calls: string[] = [];
    const response = await worker.fetchArticle(request("https://public.es/a"), async (url: string) => {
      calls.push(url);
      return new Response(null, { status: 302, headers: { location: "http://127.0.0.1/admin" } });
    });
    expect(response.status).toBe(400);
    expect(calls).toEqual(["https://public.es/a"]);
  });

  it("follows public redirects and reports the final address", async () => {
    const response = await worker.fetchArticle(request("https://public.es/a"), async (url: string) =>
      url === "https://public.es/a"
        ? new Response(null, { status: 301, headers: { location: "/b" } })
        : new Response("<p>hola</p>", { headers: { "content-type": "text/html" } })
    );
    expect((await response.json()).url).toBe("https://public.es/b");
  });

  it("stops after too many redirects and ignores a trailing dot in host names", async () => {
    const loop = await worker.fetchArticle(request("https://public.es/a"), async () =>
      new Response(null, { status: 302, headers: { location: "https://public.es/a" } })
    );
    expect(loop.status).toBe(502);
    expect(worker.isPublicWebUrl(new URL("http://localhost./"))).toBe(false);
  });
});

describe("mobile book import limits", () => {
  it.each([["book.epub", 64], ["book.pdf", 64], ["post.html", 6], ["book.txt", 6]])(
    "checks the size of %s before reading any bytes", async (name, limit) => {
      await expect(sources.fromFile({ name, size: Number(limit) * 1024 * 1024 + 1 })).rejects.toThrow(`${limit} MiB`);
    }
  );

  it("reports empty documents", async () => {
    await expect(sources.fromFile({ name: "empty.txt", size: 0 })).rejects.toThrow("vacío");
  });
});

describe("reading anchors", () => {
  it("weights chapters by text without counting markup or dropping the end", async () => {
    const { chapterWeights } = await import("../../mobile-reader/app/position.js");
    const fraction = chapterWeights([{ html: "<p><i>A</i></p>" }, { html: "<p>123456789</p>" }]);
    expect(fraction(1, 0)).toBeCloseTo(0.1);
    expect(fraction(1, 0.5)).toBeCloseTo(0.55);
    expect(fraction(1, 1)).toBe(1);
  });

  it("only prepares the visible chapter at first, then maps exact words across chapter boundaries", async () => {
    const { quickSession } = await import("../../mobile-reader/app/position.js");
    const container = document.createElement("article");
    container.innerHTML = "<p>Una palabra aquí.</p>";
    const item = { chapters: [{ html: container.innerHTML }, { html: "<p>Otra más.</p>" }] };
    const session = quickSession(item, 0, [container.firstChild], { block: 0, word: 1 }, sources.cleanHtml);
    expect(session.startIndex).toBe(1);
    expect(session.tokens.map((token: any) => token.text)).toEqual(["Una", "palabra", "aquí."]);
    expect(session.read().map((token: any) => token.text)).toEqual(["Otra", "más."]);
    expect(session.locate(2)).toMatchObject({ chapter: 0, block: 0, word: 2 });
    expect(session.locate(3)).toMatchObject({ chapter: 1, block: 0, word: 0 });
    expect(session.read()).toEqual([]);
  });
});

describe("in-book lookups", () => {
  it("recognizes a single word even with Spanish punctuation", async () => {
    const { singleWord } = await import("../../mobile-reader/app/dictionary.js");
    expect(singleWord("  «¿Cancio\u0301n?» ")).toBe("canción");
    expect(singleWord("dos palabras")).toBe("");
    expect(singleWord("https://ejemplo.es")).toBe("");
  });

  it("matches accent variants literally while keeping ñ distinct from n", async () => {
    const { phrasePattern } = await import("../../mobile-reader/app/book-search.js");
    expect("acción Accio\u0301n ACCION".match(phrasePattern("Acción"))).toHaveLength(3);
    expect("año an\u0303o ano".match(phrasePattern("ano"))).toEqual(["ano"]);
    expect("año an\u0303o ano".match(phrasePattern("año"))).toHaveLength(2);
    expect("abc+ [a-c]+".match(phrasePattern("[a-c]+"))).toEqual(["[a-c]+"]);
    expect(phrasePattern("  ")).toBeNull();
  });
});

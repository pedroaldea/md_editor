import { describe, expect, it } from "vitest";
import { applyHtmlEdits, HTML_EDIT_MARKER, HtmlEditSession, prepareHtmlDocument } from "../../src/lib/htmlEditing";

const DECK = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><title>Plan 2027 · Comité</title>
<style>.s{color:red} p > b {font-weight:700}</style>
<script>const slides = "<p>not text</p>"; if (a < b && c > d) {}</script>
</head>
<body>
<section class="s" data-sec="0"><h1>Venta 2027: 33,0&nbsp;M&euro;</h1>
<p>Crecemos un <b>6,5 %</b> con margen &amp; caja.<!-- note --> Segunda frase.</p>
<ul><li>Uno<li>Dos &lt;tres&gt;</ul>
<img src="data:image/png;base64,AAAA" alt="x">
<svg viewBox="0 0 10 10"><text x="1" y="2" class="v">7.019 €</text><rect width="1" height="1"/></svg>
<textarea>raw &amp; skip</textarea>
<p title="a > b">Con atributo</p>
</section>
</body></html>
`;

const prepare = (source: string) => prepareHtmlDocument(source, { token: "test-token" });

/** Mirrors the iframe runtime: a marked element is editable when its live text equals the file's. */
const editableTags = (prepared: ReturnType<typeof prepare>, html = prepared.instrumented) => {
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const session = new HtmlEditSession(prepared);
  const result = { matched: 0, total: prepared.tags.size };
  for (const element of Array.from(parsed.querySelectorAll(`[${HTML_EDIT_MARKER}]`))) {
    const tag = Number(element.getAttribute(HTML_EDIT_MARKER));
    if (session.tagText(tag) === element.textContent) result.matched += 1;
  }
  return result;
};

const visibleRuns = (prepared: ReturnType<typeof prepare>) =>
  prepared.segments.map((segment) => segment.text.trim()).filter(Boolean);

describe("prepareHtmlDocument", () => {
  it("finds visible text runs and skips scripts, styles, titles and textareas", () => {
    const prepared = prepare(DECK);
    const texts = visibleRuns(prepared);
    expect(texts).toEqual([
      "Venta 2027: 33,0\u00a0M€",
      "Crecemos un",
      "6,5 %",
      "con margen & caja.",
      "Segunda frase.",
      "Uno",
      "Dos <tres>",
      "7.019 €",
      "Con atributo"
    ]);
    expect(texts.join(" ")).not.toContain("not text");
  });

  it("knows the text of every marked element as the browser builds it", () => {
    const prepared = prepare(DECK);
    const { matched, total } = editableTags(prepared);
    expect(total).toBeGreaterThan(5);
    expect(matched).toBe(total);
  });

  it("injects the runtime after <head> and keeps the doctype first", () => {
    const prepared = prepare(DECK);
    expect(prepared.instrumented.startsWith("<!doctype html>")).toBe(true);
    expect(prepared.instrumented).toContain("<head><script data-mde-runtime>");
    expect(prepared.instrumented).not.toMatch(/<\/script>[^]*"test-token"/);
  });

  it("injects after the doctype when the document has no head or html tag", () => {
    const prepared = prepare("<!DOCTYPE html><title>x</title><div>Hola</div>");
    expect(prepared.instrumented.startsWith("<!DOCTYPE html><script data-mde-runtime>")).toBe(true);
  });
});

describe("applyHtmlEdits", () => {
  it("returns the original bytes when nothing changed", () => {
    const prepared = prepare(DECK);
    expect(applyHtmlEdits(prepared, new Map())).toBe(DECK);
    const unchanged = new Map(prepared.segments.map((segment) => [segment.id, segment.text]));
    expect(applyHtmlEdits(prepared, unchanged)).toBe(DECK);
  });

  it("changes only the edited characters and keeps nearby entities", () => {
    const prepared = prepare(DECK);
    const heading = prepared.segments.find((entry) => entry.text.startsWith("Venta"))!;
    const output = applyHtmlEdits(prepared, new Map([[heading.id, "Venta 2027: 34,2\u00a0M€"]]));
    expect(output).toBe(DECK.replace("33,0&nbsp;M&euro;", "34,2&nbsp;M&euro;"));
  });

  it("escapes markup characters typed by the user", () => {
    const prepared = prepare(DECK);
    const segment = prepared.segments.find((entry) => entry.text.includes("Con atributo"))!;
    const output = applyHtmlEdits(prepared, new Map([[segment.id, "A <b> & C"]]));
    expect(output).toContain("<p title=\"a > b\">A &lt;b&gt; &amp; C</p>");
  });

  it("edits several runs inside one sentence independently", () => {
    const prepared = prepare(DECK);
    const bold = prepared.segments.find((entry) => entry.text === "6,5 %")!;
    const tail = prepared.segments.find((entry) => entry.text.includes("margen"))!;
    const output = applyHtmlEdits(
      prepared,
      new Map([
        [bold.id, "7 %"],
        [tail.id, " con margen &amp; caja, y más."]
      ])
    );
    expect(output).toContain("<p>Crecemos un <b>7 %</b> con margen &amp;amp; caja, y más.<!-- note -->");
  });

  it("encodes non-ASCII as references when the file does not declare UTF-8", () => {
    const source = "<html><body><p>Hola</p></body></html>";
    const prepared = prepare(source);
    const id = prepared.segments.find((entry) => entry.text === "Hola")!.id;
    expect(applyHtmlEdits(prepared, new Map([[id, "Adiós"]]))).toBe("<html><body><p>Adi&#xf3;s</p></body></html>");
  });

  it("keeps CRLF line endings inside an edited run", () => {
    const source = '<meta charset="utf-8"><p>uno\r\ndos</p>';
    const prepared = prepare(source);
    const id = prepared.segments.find((entry) => entry.text.startsWith("uno"))!.id;
    expect(prepared.segments[id].text).toBe("uno\ndos");
    expect(applyHtmlEdits(prepared, new Map([[id, "uno\ntres"]]))).toBe('<meta charset="utf-8"><p>uno\r\ntres</p>');
  });
});

describe("HtmlEditSession", () => {
  const tagOf = (prepared: ReturnType<typeof prepare>, text: string) => {
    for (const [tag] of prepared.tags) {
      if (new HtmlEditSession(prepared).tagText(tag) === text) return tag;
    }
    throw new Error(`no tag with text ${text}`);
  };

  it("maps a block edit to the one run it touches", () => {
    const prepared = prepare(DECK);
    const session = new HtmlEditSession(prepared);
    const lead = tagOf(prepared, "Crecemos un 6,5 % con margen & caja. Segunda frase.");
    const result = session.editTag(
      lead,
      "Crecemos un 6,5 % con margen & caja. Segunda frase.",
      "Crecemos un 6,5 % con margen & caja. Tercera frase."
    );
    expect(result.ok).toBe(true);
    expect(applyHtmlEdits(prepared, session.edits)).toBe(DECK.replace("--> Segunda frase.", "--> Tercera frase."));
  });

  it("keeps working after a script splits figures into their own spans", () => {
    const source = '<meta charset="utf-8"><div class="up">De un 2026 que cae a un 2027 que crece: 33,26 M€, entre todos.</div>';
    const prepared = prepare(source);
    // What the deck's "hide figures" script leaves in the DOM.
    const split = prepared.instrumented.replace("33,26 M€", '<span class="n">33,26 M€</span>');
    expect(editableTags(prepared, split).matched).toBe(1);

    const session = new HtmlEditSession(prepared);
    const tag = [...prepared.tags.keys()][0];
    const before = "De un 2026 que cae a un 2027 que crece: 33,26 M€, entre todos.";
    const result = session.editTag(tag, before, before.replace("33,26", "33,40"));
    expect(result).toMatchObject({ ok: true });
    expect(applyHtmlEdits(prepared, session.edits)).toBe(source.replace("33,26", "33,40"));
  });

  it("lets an edit run across bold text and keeps the markup", () => {
    const prepared = prepare(DECK);
    const session = new HtmlEditSession(prepared);
    const old = "Crecemos un 6,5 % con margen & caja. Segunda frase.";
    const lead = tagOf(prepared, old);
    session.editTag(lead, old, "Crecemos un 7 % sin margen & caja. Segunda frase.");
    // Minimal diff: the "n" shared by "con" and "sin" stays where it was, outside the bold run.
    expect(applyHtmlEdits(prepared, session.edits)).toContain("<p>Crecemos un <b>7 % si</b>n margen &amp; caja.<!-- note -->");
    expect(session.tagText(lead)).toBe("Crecemos un 7 % sin margen & caja. Segunda frase.");
  });

  it("refuses a block whose text no longer matches and reverts cleanly", () => {
    const prepared = prepare(DECK);
    const session = new HtmlEditSession(prepared);
    const old = "Crecemos un 6,5 % con margen & caja. Segunda frase.";
    const lead = tagOf(prepared, old);
    expect(session.editTag(lead, "something else", "x")).toEqual({ ok: false, reason: "out-of-date" });

    const result = session.editTag(lead, old, old.replace("caja", "tesorería"));
    if (!result.ok) throw new Error("expected ok");
    expect(session.tagText(lead)).toBe(old.replace("caja", "tesorería"));
    const texts = session.revert(result.changes);
    expect(texts[lead]).toBe(old);
    expect(session.edits.size).toBe(0);
    expect(applyHtmlEdits(prepared, session.edits)).toBe(DECK);
  });

  it("edits a literal that a script renders, escaped for JavaScript", () => {
    const source = '<meta charset="utf-8"><p id="x"></p><script>const D = { pump: "Bomba de engranajes" };</script>';
    const prepared = prepare(source);
    const session = new HtmlEditSession(prepared);
    const resolved = session.resolveLiteral("Bomba de engranajes");
    if (!resolved.ok) throw new Error("expected literal");
    session.editLiteral(resolved.segment.id, "Bomba de engranajes", 'Bomba "de" pistones');
    expect(applyHtmlEdits(prepared, session.edits)).toContain('pump: "Bomba \\"de\\" pistones"');
    expect(session.resolveLiteral("Total 36")).toEqual({ ok: false, reason: "not-found" });
  });
});

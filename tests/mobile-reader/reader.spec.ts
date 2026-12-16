import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const paragraphs = (count: number) =>
  Array.from({ length: count }, (_, index) => `Párrafo ${index + 1}: la lectura biónica resalta el comienzo de cada palabra para leer más rápido.`).join("\n\n");

const pasteText = async (page: Page, text: string) => {
  await page.getByRole("button", { name: /Pegar texto/u }).click();
  await page.locator("#paste-input").fill(text);
  await page.getByRole("button", { name: "Leer", exact: true }).last().click();
  await expect(page.locator("#reader")).toBeVisible();
};

/** A real two-chapter EPUB, zipped with the system zip tool. */
const makeEpub = () => {
  const dir = mkdtempSync(path.join(tmpdir(), "md-reader-epub-"));
  const book = path.join(dir, "book");
  mkdirSync(path.join(book, "META-INF"), { recursive: true });
  mkdirSync(path.join(book, "OEBPS"), { recursive: true });
  writeFileSync(path.join(book, "mimetype"), "application/epub+zip");
  writeFileSync(
    path.join(book, "META-INF/container.xml"),
    `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`
  );
  writeFileSync(
    path.join(book, "OEBPS/content.opf"),
    `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>El libro de prueba</dc:title><dc:creator>Ana Autora</dc:creator></metadata>
    <manifest><item id="c1" href="text/c1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="text/c2.xhtml" media-type="application/xhtml+xml"/><item id="css" href="style.css" media-type="text/css"/></manifest>
    <spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>`
  );
  mkdirSync(path.join(book, "OEBPS/text"), { recursive: true });
  const chapter = (title: string, body: string) =>
    `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>${title}</title></head><body><h1>${title}</h1>${body}</body></html>`;
  writeFileSync(path.join(book, "OEBPS/text/c1.xhtml"), chapter("Capítulo uno", "<p>Érase una vez un lector que leía en el iPhone.</p><script>window.hacked = 1</script>"));
  writeFileSync(path.join(book, "OEBPS/text/c2.xhtml"), chapter("Capítulo dos", "<p>Y el segundo capítulo también se podía leer.</p>"));
  writeFileSync(path.join(book, "OEBPS/style.css"), "p { color: red }");
  const file = path.join(dir, "libro.epub");
  execFileSync("zip", ["-X", "-0", "-q", file, "mimetype"], { cwd: book });
  execFileSync("zip", ["-X", "-r", "-q", file, "META-INF", "OEBPS"], { cwd: book });
  return file;
};

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (error) => {
    throw error;
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Md Reader" })).toBeVisible();
});

test("pasted text opens with bionic reading and remembers where you stopped", async ({ page }) => {
  await pasteText(page, paragraphs(60));
  await expect(page.locator("#content p")).toHaveCount(60);

  await page.locator("#bionic-toggle").click();
  await expect(page.locator("#bionic-toggle")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#content mdr-w").first()).toBeVisible();
  await expect(page.locator("#content p").first()).toHaveText(/^Párrafo 1: la lectura biónica/u);

  await page.locator("#content p").nth(40).evaluate((element) => element.scrollIntoView({ block: "start" }));
  await page.waitForTimeout(700);
  await page.locator("#back").click();
  await expect(page.locator("#home")).toBeVisible();
  const recent = page.locator(".recent-item").first();
  await expect(recent).toContainText("Párrafo 1");
  await expect(recent).not.toContainText(/·\s0\s%/u);

  await page.reload();
  await page.locator(".recent-item").first().click();
  const top = await page.locator("#content p").evaluateAll((elements) => {
    const bar = document.querySelector(".reader-bar")!.getBoundingClientRect().bottom;
    return elements.findIndex((element) => element.getBoundingClientRect().bottom > bar + 4);
  });
  expect(top).toBeGreaterThanOrEqual(39);
  expect(top).toBeLessThanOrEqual(41);
});

test("quick read starts at the paragraph on screen and returns to where it stopped", async ({ page }) => {
  await pasteText(page, paragraphs(40));
  await page.locator("#content p").nth(10).evaluate((element) => element.scrollIntoView({ block: "start" }));
  await page.waitForTimeout(200);
  await page.locator("#quick-open").click();

  const overlay = page.locator("#mdr-quickread-host .overlay");
  await expect(overlay).toBeVisible();
  const word = page.locator("#mdr-quickread-host .word");
  await expect(word).toHaveText("Párrafo");
  await expect(page.locator("#mdr-quickread-host .context")).toContainText("Párrafo 11:");

  // Tapping the word plays and pauses on touch screens.
  await page.locator("#mdr-quickread-host .stage").click();
  await expect(page.locator("#mdr-quickread-host [data-action='play']")).toHaveText("Pausa");
  await page.locator("#mdr-quickread-host .stage").click();
  await expect(page.locator("#mdr-quickread-host [data-action='play']")).not.toHaveText("Pausa");

  // Jump ten paragraphs (15 words each) ahead, then close.
  await page.locator("#mdr-quickread-host .progress").evaluate((input: HTMLInputElement) => {
    input.value = String(15 * 10 + 3);
    input.dispatchEvent(new Event("input"));
  });
  await expect(page.locator("#mdr-quickread-host .context")).toContainText("Párrafo 21:");
  await page.locator("#mdr-quickread-host [data-action='close']").click();
  await expect(overlay).toHaveCount(0);
  const top = await page.locator("#content p").evaluateAll((elements) => {
    const bar = document.querySelector(".reader-bar")!.getBoundingClientRect().bottom;
    return elements.findIndex((element) => element.getBoundingClientRect().bottom > bar + 4);
  });
  expect(top).toBe(20);
});

test("an EPUB opens as a book with chapters, without running its scripts", async ({ page }) => {
  await page.locator("#file-input").setInputFiles(makeEpub());
  await expect(page.locator("#reader-title")).toHaveText("El libro de prueba");
  await expect(page.locator("#content")).toContainText("Érase una vez un lector");
  expect(await page.evaluate(() => (window as unknown as { hacked?: number }).hacked)).toBeUndefined();
  await expect(page.locator("#chapter-label")).toHaveText("1 / 2");

  await page.locator("#next-chapter").click();
  await expect(page.locator("#content")).toContainText("segundo capítulo");
  await page.locator("#toc-open").click();
  await page.getByRole("button", { name: "Capítulo uno" }).click();
  await expect(page.locator("#content")).toContainText("Érase una vez");

  await page.locator("#back").click();
  await expect(page.locator(".recent-item").first()).toContainText("Libro · Ana Autora");
});

test("a PDF is read as text, page by page", async ({ page }) => {
  await page.locator("#file-input").setInputFiles(path.resolve("tests/fixtures/md-editor-redaction-smoke.pdf"));
  await expect(page.locator("#reader")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator("#content p").first()).toHaveText("PDF.js integration test Select this text.");
  await expect(page.locator("#chapter-label")).toHaveText("");
});

test("a shared link is downloaded by the Worker and shown without the page clutter", async ({ page }) => {
  await page.route("**/api/fetch?*", async (route) => {
    const target = new URL(route.request().url()).searchParams.get("url");
    await route.fulfill({
      json: {
        url: target,
        contentType: "text/html; charset=utf-8",
        body: `<html><head><title>Cómo leer más | Revista</title><meta property="og:site_name" content="Revista"></head><body>
          <nav>Inicio Suscríbete</nav>
          <article><h1>Cómo leer más</h1><p>${"Leer cada día un poco cambia la forma en que pensamos y escribimos. ".repeat(5)}</p>
          <aside class="newsletter">Apúntate a la newsletter</aside>
          <p>${"La constancia importa más que la velocidad cuando se trata de leer. ".repeat(5)}</p></article></body></html>`
      }
    });
  });
  await page.goto("/?url=" + encodeURIComponent("Mira esto https://revista.es/leer-mas"));
  await expect(page.locator("#reader-title")).toHaveText("Cómo leer más");
  await expect(page.locator("#content")).toContainText("La constancia importa");
  await expect(page.locator("#content")).not.toContainText("newsletter");
  await expect(page.locator("#content")).not.toContainText("Suscríbete");
  expect(new URL(page.url()).search).toBe("");
});

test("a link the Shortcut encodes keeps its own query", async ({ page }) => {
  let asked = "";
  await page.route("**/api/fetch?*", async (route) => {
    asked = new URL(route.request().url()).searchParams.get("url") ?? "";
    await route.fulfill({
      json: { url: asked, contentType: "text/html", body: `<html><head><title>Nota</title></head><body><article><h1>Nota</h1><p>${"Texto de prueba para leer. ".repeat(20)}</p></article></body></html>` }
    });
  });
  // Exactly what the Shortcut's «Codificar URL» builds: «:» and «/» stay, «?», «=» and «&» are encoded.
  await page.goto("/?url=https://revista.es/nota%3Fid%3D7%26page%3D2");
  await expect(page.locator("#reader-title")).toHaveText("Nota");
  expect(asked).toBe("https://revista.es/nota?id=7&page=2");
});

test("download errors are explained on the home screen", async ({ page }) => {
  await page.route("**/api/fetch?*", (route) => route.fulfill({ status: 502, json: { error: "La web respondió con un error (403)." } }));
  await page.locator("#link-input").fill("https://cerrado.es/articulo");
  await page.getByRole("button", { name: "Leer", exact: true }).first().click();
  await expect(page.locator("#status")).toHaveText("La web respondió con un error (403).");
  await expect(page.locator("#home")).toBeVisible();
});

test("theme, size and font settings apply to the reading view and persist", async ({ page }) => {
  await pasteText(page, paragraphs(3));
  await page.locator("#reader [data-open-settings]").click();
  await page.getByRole("radio", { name: "Sepia" }).click();
  await page.getByRole("button", { name: "Letra más grande" }).click();
  await page.getByRole("radio", { name: "Sans" }).click();
  await page.getByRole("button", { name: "Listo" }).click();
  const read = () =>
    page.locator("#content").evaluate((element) => {
      const style = getComputedStyle(element);
      return { bg: getComputedStyle(document.body).backgroundColor, size: style.fontSize, font: style.fontFamily };
    });
  const before = await read();
  expect(before.bg).toBe("rgb(245, 236, 217)");
  expect(before.size).toBe("21px");
  expect(before.font).toMatch(/apple-system|system-ui/u);
  await page.reload();
  await page.locator(".recent-item").first().click();
  expect(await read()).toEqual(before);
});

test("the page fits the screen without sideways scrolling", async ({ page }) => {
  await pasteText(page, paragraphs(5));
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await page.locator("#back").click();
  const homeOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(homeOverflow).toBeLessThanOrEqual(0);
});

test("articles without <p> tags still read from where you are", async ({ page }) => {
  const sentence = (n: number) => `Frase número ${n} de un ensayo escrito sin etiquetas de párrafo, como los de Paul Graham.`;
  const body = Array.from({ length: 30 }, (_, index) => sentence(index + 1)).join("<br><br>");
  await page.route("**/api/fetch?*", (route) =>
    route.fulfill({
      json: {
        url: "https://ensayos.es/uno",
        contentType: "text/html",
        body: `<html><head><title>Ensayo</title></head><body><table><tr><td><font>${body}<blockquote>Una cita al final del ensayo.</blockquote>Cierre.</font></td></tr></table></body></html>`
      }
    })
  );
  await page.locator("#link-input").fill("https://ensayos.es/uno");
  await page.getByRole("button", { name: "Leer", exact: true }).first().click();
  await expect(page.locator("#content p").first()).toHaveText(sentence(1));
  expect(await page.locator("#content p").count()).toBeGreaterThanOrEqual(30);

  await page.locator("#bionic-toggle").click();
  await expect(page.locator("#content mdr-w").first()).toBeVisible();
  expect(await page.evaluate(() => scrollY)).toBeLessThan(50);

  await page.locator("#quick-open").click();
  await expect(page.locator("#mdr-quickread-host .word")).toHaveText("Frase");
  await expect(page.locator("#mdr-quickread-host .context")).toContainText("número 1 de");
});

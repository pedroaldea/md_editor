import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

function illustratedBook(dir: string, intro = "<h1>Inicio</h1><p>El puerto.</p>") {
  mkdirSync(dir + "/META-INF", { recursive: true });
  mkdirSync(dir + "/book/text", { recursive: true });
  writeFileSync(dir + "/mimetype", "application/epub+zip");
  writeFileSync(dir + "/META-INF/container.xml", '<container><rootfiles><rootfile full-path="book/book.opf"/></rootfiles></container>');
  writeFileSync(dir + "/book/book.opf", `<package><metadata><title>El cuaderno</title></metadata><manifest>
    <item id="a" href="text/a.xhtml" media-type="application/xhtml+xml"/>
    <item id="b" href="text/b.xhtml" media-type="application/xhtml+xml"/>
    <item id="c" href="text/c.xhtml" media-type="application/xhtml+xml"/>
    <item id="i" href="mi%20imagen.png" media-type="image/png"/>
    </manifest><spine><itemref idref="a"/><itemref idref="b"/><itemref idref="c"/></spine></package>`);
  copyFileSync("mobile-reader/app/icons/icon-512.png", dir + "/book/mi imagen.png");
  const chapter = (body: string) => `<html xmlns="http://www.w3.org/1999/xhtml"><body>${body}</body></html>`;
  writeFileSync(dir + "/book/text/a.xhtml", chapter(intro));
  writeFileSync(dir + "/book/text/b.xhtml", chapter('<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><title>Mapa</title><image xlink:href="../mi%20imagen.png"/></svg>'));
  const words = Array.from({length: 400}, (_, i) => `Escala${i} en la isla.`).join(" ");
  writeFileSync(dir + "/book/text/c.xhtml", chapter(`<h1>La travesía</h1><p>${words}</p>
    <figure><img alt="Faro" src="../mi%20imagen.png"/><figcaption>El faro</figcaption></figure>
    <img src="https://invalid.example/tracker.png"/>`));
  execFileSync("zip", ["-0q", "test.epub", "mimetype"], { cwd: dir });
  execFileSync("zip", ["-rq", "test.epub", "META-INF", "book"], { cwd: dir });
  return dir + "/test.epub";
}

async function checkPlace(page: Page) {
  await page.click("#quick-open");
  await expect(page.locator(".overlay .word")).toHaveText("Escala100");
  await expect(page.locator(".overlay .context")).toContainText("Escala100 en la isla.");
  await page.click("[data-action=close]");
}

test("complete pages, image-only spine items, zoom, backwards and continuous mode", async ({ page, browserName }, info) => {
  await page.setViewportSize({ width: 382, height: 580 });
  await page.goto("/");
  await page.locator("#file-input").setInputFiles(illustratedBook(info.outputPath("book")));
  await expect(page.locator("#chapter-label")).toHaveText("1 / 3");
  await expect(page.locator("#prev-page")).toBeDisabled();
  await page.click("#next-page");
  await expect(page.locator("#chapter-label")).toHaveText("2 / 3");
  const img = page.locator("#content img");
  await expect(img).toHaveAttribute("src", /^blob:/u);
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(512);
  await img.click();
  await expect(page.locator("#illustration img")).toBeVisible();
  await page.click("#illustration button");
  await page.click("#next-page");
  await expect(page.locator("#chapter-label")).toHaveText("3 / 3");
  await expect(img).toHaveCount(1);
  await page.evaluate(() => document.fonts.ready);
  if (browserName === "chromium") await page.mouse.wheel(0, 900);
  await page.evaluate(() => scrollTo(0, 900));
  await page.click("#next-page");
  await expect(page.locator("#page-number")).toHaveText(/^2 \/ /u);
  await page.click("#quick-open");
  const sentence = await page.locator(".overlay .context").textContent();
  expect(sentence).toMatch(/Escala[1-9]\d*/u);
  await page.click("[data-action=close]");
  await page.keyboard.press("ArrowRight");
  await page.click("#prev-page");
  await expect(page.locator("#page-number")).toHaveText(/^2 \/ /u);
  await page.click("#quick-open");
  await expect(page.locator(".overlay .context")).toHaveText(sentence!);
  await page.click("[data-action=close]");
  expect(await page.evaluate(() => [scrollY, document.documentElement.scrollWidth, document.documentElement.scrollHeight])).toEqual([0,382,580]);
  await page.click("#reader [data-open-settings]");
  await page.getByRole("radio", { name: "Continua" }).click();
  await page.click("#settings .wide");
  await expect(page.locator("#next-page")).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeGreaterThan(580);
});

// Supply a loopback server running the 9337f2e build to exercise a real
// service worker upgrade. The regular run covers same-version reimports.
test.describe("library", () => {
  test.use({ serviceWorkers: "allow" });
  test("one recent, same phrase after restoring art, reflow and offline reopen", async ({ page, baseURL }, info) => {
    test.setTimeout(90000);
    const previous = process.env.MD_PREVIOUS_URL;
    if (previous) expect(previous).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/u);
    let source = previous || baseURL!;
    const server = createServer(async (req, res) => {
      const response = await fetch(new URL(req.url!, source));
      res.writeHead(response.status, { "content-type": response.headers.get("content-type")!, "cache-control": "no-store" });
      res.end(Buffer.from(await response.arrayBuffer()));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    const file = illustratedBook(info.outputPath("book"));
    try {
      await page.goto(origin);
      await page.evaluate(async () => { await navigator.serviceWorker.ready; });
      await page.locator("#file-input").setInputFiles(file);
      await page.click("#toc-open");
      await page.getByRole("button", { name: "La travesía" }).click();
      await expect(page.locator("#chapter-label")).toHaveText(previous ? "2 / 2" : "3 / 3");
      await page.click("#quick-open");
      await page.locator(".overlay .progress").evaluate((input: HTMLInputElement) => {
        input.value = "402";
        input.dispatchEvent(new Event("input"));
      });
      await expect(page.locator(".overlay .word")).toHaveText("Escala100");
      await page.click("[data-action=close]");
      await page.click("#back");
      await expect(page.locator(".recent-item")).toHaveCount(1);
      if (previous) {
        source = baseURL!;
        await page.evaluate(async () => {
          const reg = await navigator.serviceWorker.ready;
          const changed = new Promise<void>(resolve => navigator.serviceWorker.addEventListener("controllerchange", () => resolve(), {once:true}));
          await reg.update();
          await changed;
        });
        await page.reload();
        await page.click(".recent-item");
        await expect(page.locator("#page-number")).toBeVisible();
        await checkPlace(page);
        await page.click("#back");
        await expect(page.locator(".recent-item")).toHaveCount(1);
      }
      await page.locator("#file-input").setInputFiles(file);
      await expect(page.locator("#chapter-label")).toHaveText("3 / 3");
      await checkPlace(page);
      await page.click("#reader [data-open-settings]");
      await page.click('[data-setting="bigger"]');
      await page.getByRole("radio", { name: "Sans" }).click();
      await page.click("#settings .wide");
      await page.setViewportSize({width:594,height:368});
      await checkPlace(page);
      await page.click("#back");
      await expect(page.locator(".recent-item")).toHaveCount(1);
    } finally {
      server.close();
      server.closeAllConnections();
    }
    await page.reload();
    await page.click(".recent-item");
    await checkPlace(page);
    await page.click("#toc-open");
    await page.getByRole("button", { name: "Mapa" }).click();
    await expect.poll(() => page.locator("#content img").evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(512);
  });
});

test("Bio keeps EPUB illustrations and MathML live while changing prose", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const book = illustratedBook(info.outputPath("math"), `<p>Calculamos la velocidad de la ola.</p>
    <p><math xmlns="http://www.w3.org/1998/Math/MathML"><mi>v</mi><mo>=</mo>
      <mfrac><mtext>distancia</mtext><mtext>tiempo</mtext></mfrac></math></p>
    <img alt="Mapa" src="../mi%20imagen.png"/>`);
  await page.locator("#file-input").setInputFiles(book);
  const image = page.locator("#content img");
  const math = page.locator("#content math");
  await expect(math.locator("mfrac")).toBeVisible();
  await expect(image).toBeVisible();
  const url = await image.getAttribute("src");
  const formula = await math.innerHTML();
  for (const active of [true, false, true]) {
    await page.click("#bionic-toggle");
    await expect(page.locator("#content p").first().locator("mdr-f").first()).toBeVisible({ visible: active });
    expect(await math.innerHTML()).toBe(formula);
    expect(await image.getAttribute("src")).toBe(url);
    expect(await image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(512);
  }
  await image.click();
  await expect(page.locator("#illustration img")).toBeVisible();
  await page.click("#illustration button");
  await page.reload();
  await expect(page.locator("#bionic-toggle")).toHaveAttribute("aria-pressed", "true");
  await expect(math.locator("mfrac")).toBeVisible();
  await expect(image).toBeVisible();
});

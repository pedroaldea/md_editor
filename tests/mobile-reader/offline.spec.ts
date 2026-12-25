import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

// A tiny preface, one multi-screen paragraph and 20 long chapters.
function unevenBook(dir: string) {
  mkdirSync(dir + "/META-INF", { recursive: true });
  writeFileSync(dir + "/mimetype", "application/epub+zip");
  writeFileSync(dir + "/META-INF/container.xml", '<container><rootfiles><rootfile full-path="book.opf"/></rootfiles></container>');
  const body = Array.from({ length: 600 }, (_, i) => `Tramo${i} de nuestra travesía por el mar.`).join(" ");
  let manifest = "";
  let spine = "";
  for (let i = 0; i < 22; i++) {
    manifest += `<item id="c${i}" href="${i}.xhtml" media-type="application/xhtml+xml"/>`;
    spine += `<itemref idref="c${i}"/>`;
    const text = i === 0 ? "Prólogo breve." : i === 1 ? body : body.replaceAll(". ", ".</p><p>");
    writeFileSync(dir + "/" + i + ".xhtml", `<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>Isla ${i}</h1><p>${text}</p></body></html>`);
  }
  writeFileSync(dir + "/book.opf", `<package><metadata><title>El viaje</title></metadata><manifest>${manifest}</manifest><spine>${spine}</spine></package>`);
  const book = dir + "/book.epub";
  execFileSync("zip", ["-0q", book, "mimetype"], { cwd: dir });
  execFileSync("zip", ["-rq", book, "META-INF", "book.opf", ...Array.from({ length: 22 }, (_, i) => i + ".xhtml")], { cwd: dir });
  return book;
}

test.use({ serviceWorkers: "allow" });

test("offline handoff across pages, rotation, Quick Read and a cold reopen of an uneven EPUB", async ({ context, page, baseURL, browserName }, info) => {
  test.setTimeout(90_000);
  // WebKit's setOffline can stop navigation before dispatching a fetch event.
  // Give each test its own loopback origin and physically stop serving it.
  const server = createServer(async (req, res) => {
    const path = new URL(req.url!, baseURL).pathname;
    const response = await fetch(new URL(path, baseURL));
    res.writeHead(response.status, { "content-type": response.headers.get("content-type") || "application/octet-stream" });
    res.end(Buffer.from(await response.arrayBuffer()));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  try {
    await page.goto(url + "?text=" + encodeURIComponent("El faro de la isla"));
    await expect(page.locator("#content")).toHaveText("El faro de la isla");
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) {
        await new Promise((resolve) => navigator.serviceWorker.addEventListener("controllerchange", resolve, { once: true }));
      }
    });
    const urls = await page.evaluate(async () => {
      const cache = await caches.open((await caches.keys())[0]);
      return (await cache.keys()).map((request) => request.url);
    });
    expect(urls.some((entry) => entry.endsWith("/vendor/literata.woff2"))).toBe(true);
    expect(urls.some((entry) => entry.includes("?") || entry.includes("/api/"))).toBe(false);
  } finally {
    server.close();
    server.closeAllConnections();
  }
  if (browserName === "chromium") await context.setOffline(true);
  await page.reload();
  await expect(page.locator("#content")).toHaveText("El faro de la isla");
  await page.click("#back");
  await expect(page.locator(".recent-item")).toContainText("El faro de la isla");
  await page.click(".recent-item");
  await page.click("#lookup-open");
  await page.click("#lookup-dictionary");
  await page.fill("#lookup-query", "faro");
  await page.click("#lookup-submit");
  await expect(page.locator("#lookup-results")).toContainText("Torre costera");
  await page.click("#lookup-close");
  await page.click("#back");
  const book = unevenBook(info.outputPath("book"));
  await page.locator("#file-input").setInputFiles(book);
  await expect(page.locator("#chapter-label")).toHaveText("1 / 22", { timeout: 20_000 });
  await expect(page.locator("#percent")).toHaveText("0 %");
  await page.click("#lookup-open");
  await page.fill("#lookup-query", "Isla 21");
  await page.click("#lookup-submit");
  await expect(page.locator("#lookup-results button")).toHaveCount(1, {timeout: 15000});
  await page.click("#lookup-results button");
  await expect(page.locator("#chapter-label")).toHaveText("22 / 22");
  await page.click("#toc-open");
  await page.locator("#toc-list button").first().click();
  await page.click("#reader [data-open-settings]");
  await page.getByRole("radio", { name: "Continua" }).click();
  await page.click("#settings .wide");
  await page.click("#next-chapter");
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight / 2));
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#percent")).toHaveText(/^[23] %$/u);
  const word = page.locator("#mdr-quickread-host .word");
  const close = page.locator("#mdr-quickread-host [data-action=close]");
  await page.click("#quick-open");
  const original = await word.textContent();
  const sentence = await page.locator("#mdr-quickread-host .context").textContent();
  // The number of words per screen varies with viewport and font. Check
  // against the actual line on screen instead of assuming a fixed page size.
  const number = Number(/Tramo(\d+)/u.exec(sentence!)?.[1]);
  expect(number).toBeGreaterThan(300);
  const lineY = await page.locator("#content p").evaluate((p, marker) => {
    const node = p.firstChild!;
    const offset = node.textContent!.indexOf(marker);
    const range = document.createRange();
    range.setStart(node, offset);
    range.setEnd(node, offset + marker.length);
    return range.getBoundingClientRect().top - document.querySelector(".reader-bar")!.getBoundingClientRect().bottom;
  }, "Tramo" + number);
  expect(Math.abs(lineY)).toBeLessThan(100);
  await close.click();
  await page.click("#reader [data-open-settings]");
  await page.click('[data-setting="bigger"]');
  await page.getByRole("radio", { name: "Sans" }).click();
  await page.click("#settings .wide");
  const { width, height } = page.viewportSize()!;
  await page.setViewportSize({ width: height, height: width });
  await page.click("#quick-open");
  await expect(word).toHaveText(original!);
  await expect(page.locator("#mdr-quickread-host .context")).toHaveText(sentence!);
  const play = page.locator("#mdr-quickread-host [data-action=play]");
  await play.click();
  await expect(word).not.toHaveText(original!);
  await play.click();
  await expect(play).toHaveText("Leer");
  const stopped = await word.textContent();
  const stoppedSentence = await page.locator("#mdr-quickread-host .context").textContent();
  await page.reload();
  await expect(word).toHaveText(stopped!);
  await expect(play).toHaveText("Leer");
  await expect(page.locator("#mdr-quickread-host .context")).toHaveText(stoppedSentence!);
  await close.click();
  await page.click("#back");
  await expect(page.locator(".recent-item").first()).toContainText("El viaje");
  await page.close();
  const fresh = await context.newPage();
  await fresh.goto(url);
  await fresh.locator(".recent-item").first().click();
  await expect(fresh.locator("#chapter-label")).toHaveText("2 / 22");
  expect(await fresh.evaluate(() => scrollY / document.documentElement.scrollHeight)).toBeGreaterThan(0.4);
  await fresh.click("#quick-open");
  await expect(fresh.locator("#mdr-quickread-host .word")).toHaveText(stopped!);
  await expect(fresh.locator("#mdr-quickread-host .context")).toHaveText(stoppedSentence!);
});

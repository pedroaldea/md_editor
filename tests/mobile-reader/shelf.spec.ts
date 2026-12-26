import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";

async function openText(page: Page) {
  await page.setViewportSize({ width: 382, height: 580 });
  await page.goto("/");
  const text = Array.from({ length: 1500 }, (_, i) => "Ruta" + i).join(" ");
  await page.locator("#file-input").setInputFiles({
    name: "El recorrido de una expedición al otro lado de la cordillera.txt",
    mimeType: "text/plain", buffer: Buffer.from(text)
  });
  await page.waitForSelector("#content p");
  await page.evaluate(() => document.fonts.ready);
}

test("featured book, local cover, fallback, old library and reopening without duplicates", async ({ page }, info) => {
  await openText(page);
  await page.click("#next-page");
  const percentage = await page.locator("#percent").innerText();
  await page.click("#back");
  await expect(page.locator("#continue-list .book-progress")).toHaveText(percentage);
  await page.setViewportSize({ width: 320, height: 560 });
  const dir = info.outputPath("epub");
  mkdirSync(dir + "/META-INF", { recursive: true });
  writeFileSync(dir + "/META-INF/container.xml", '<container><rootfiles><rootfile full-path="book.opf"/></rootfiles></container>');
  writeFileSync(dir + "/book.opf", `<package><metadata><title>El mar</title></metadata><manifest>
    <item id="a" href="a.xhtml" media-type="application/xhtml+xml"/>
    <item id="i" href="i.png" media-type="image/png" properties="cover-image"/>
    </manifest><spine><itemref idref="a"/></spine></package>`);
  copyFileSync("mobile-reader/app/icons/icon-512.png", dir + "/i.png");
  writeFileSync(dir + "/a.xhtml", '<html xmlns="http://www.w3.org/1999/xhtml"><body><p>El puerto.</p></body></html>');
  execFileSync("zip", ["-rq", "mar.epub", "META-INF", "book.opf", "a.xhtml", "i.png"], { cwd: dir });
  await page.locator("#file-input").setInputFiles(dir + "/mar.epub");
  await page.waitForSelector("#content img");
  await page.click("#reader [data-open-themes]");
  await page.check("#bed");
  await page.click("#settings .wide");
  await page.click("#reveal");
  await page.click("#back");
  const cover = page.locator("#continue-list .jacket img");
  await expect(cover).toHaveAttribute("src", /^data:image\/jpeg/);
  expect(await cover.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeLessThanOrEqual(260);
  await expect(page.locator("#recent-list .jacket")).toContainText("expedición");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  // Simulate an existing import with a cover chapter and no thumbnail metadata.
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const db = indexedDB.open("md-reader");
    db.onsuccess = () => {
      const tx = db.result.transaction("items", "readwrite");
      const store = tx.objectStore("items");
      const cursor = store.index("openedAt").openCursor(null, "prev");
      cursor.onsuccess = () => {
        const book = cursor.result!.value;
        delete book.coverIndex;
        store.put(book);
        store.delete(["cover", book.id]);
      };
      tx.oncomplete = () => { db.result.close(); resolve(); };
      tx.onabort = () => reject(tx.error);
    };
  }));
  await page.reload();
  await expect(cover).toBeVisible();
  await page.click("#recent-list .recent-item");
  await expect(page.locator("#reader")).toHaveClass(/quiet/);
  await page.click("#reveal");
  await page.click("#back");
  await expect(page.locator("#continue-list")).toContainText("expedición");
  await expect(page.locator(".recent-item")).toHaveCount(2);
});

test("bedtime uses both lower corners, restores after refresh and preserves the underlying theme", async ({ page }) => {
  await openText(page);
  await page.click("#reader [data-open-themes]");
  await page.click("[data-theme-option=sepia]");
  await page.check("#bed");
  await page.click("#settings .wide");
  await expect(page.locator("#reader")).toHaveClass(/quiet/);
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(0, 0, 0)");
  await page.mouse.click(10, 510);
  await expect(page.locator("#page-number")).toHaveText(/^2 \/ /);
  await page.mouse.click(350, 501);
  await expect(page.locator("#page-number")).toHaveText(/^3 \/ /);
  await page.reload();
  await expect(page.locator("#reader")).toHaveClass(/quiet/);
  await expect(page.locator("#page-number")).toHaveText(/^3 \/ /);
  await page.mouse.click(190, 256);
  await page.click("#quick-open");
  await expect(page.locator(".overlay")).toHaveCSS("background-color", "rgb(0, 0, 0)");
  await page.click("[data-action=close]");
  await page.click("#reader [data-open-settings]");
  await page.uncheck("#bed");
  await page.click("#settings .wide");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(245, 236, 217)");
});

test("monthly totals count plausible turns and playback only, persisting across reload", async ({ page }) => {
  await openText(page);
  await page.click("#next-page");
  await page.click("#prev-page");
  const data = () => page.evaluate(() => {
    const key = Object.keys(localStorage).find(key => key.startsWith("md-reader-stats-"));
    return key ? Object.values(JSON.parse(localStorage.getItem(key)!))[0] : null;
  }) as Promise<{ words: number; quick: number; seconds: number } | null>;
  expect(await data()).toBeNull();
  await page.evaluate(() => {
    const now = performance.now.bind(performance);
    performance.now = () => now() + 18000;
  });
  await page.click("#next-page");
  const sample = (await data())!;
  expect(sample.words).toBeGreaterThan(15);
  expect(sample.seconds).toBeGreaterThanOrEqual(18);
  expect(sample.quick).toBe(0);
  await page.click("#quick-open");
  const slider = page.locator(".overlay .progress");
  await slider.evaluate((el: HTMLInputElement) => {
    el.value = "900";
    el.dispatchEvent(new Event("input"));
  });
  await page.click("[data-action=play]");
  await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThan(901);
  await page.click("[data-action=play]");
  const played = Number(await slider.inputValue()) - 900;
  await page.click("[data-action=close]");
  await page.click("#back");
  await page.waitForSelector("#stats-open");
  expect(await data()).toMatchObject({ words: sample.words + played, quick: played });
  await page.reload();
  await page.click("#stats-open");
  await expect(page.locator("#stats-words")).toHaveText(String(sample.words + played));
  await expect(page.locator("#stats-chart .read")).toHaveCount(1);
  await expect(page.locator("#month-next")).toBeDisabled();
  await page.click("#month-prev");
  await expect(page.locator("#stats-words")).toHaveText("0");
  await page.click("#month-next");
  await expect(page.locator("#stats-days")).toHaveText("1");
});

test("one tap turns from either margin and focus has a visible exit without covering the text", async ({ page, browserName }) => {
  await openText(page);
  const tap = (x: number) => browserName === "webkit" ? page.touchscreen.tap(x, 280) : page.mouse.click(x, 280);
  await tap(375);
  await expect(page.locator("#page-number")).toHaveText(/^2 \/ /);
  await tap(6);
  await expect(page.locator("#page-number")).toHaveText(/^1 \/ /);
  await tap(191);
  const exit = page.getByRole("button", { name: /Salir del modo foco/ });
  await expect(exit).toBeVisible();
  await expect(exit).toHaveCSS("opacity","1");
  const rect = (await exit.boundingBox())!;
  expect(rect.y + rect.height).toBeLessThanOrEqual((await page.locator("#content").boundingBox())!.y);
  await tap(287);
  await expect(page.locator("#page-number")).toHaveText(/^2 \/ /);
  await exit.click();
  await expect(page.locator("#quick-open")).toBeVisible();
  await page.click("#quick-open");
  expect(await page.locator(".overlay .word").innerText()).not.toBe("Ruta0");
  await page.click("[data-action=close]");
  await page.click("#quiet");
  await expect(exit).toBeVisible();
  await tap(191);
  await expect(exit).toBeHidden();
  await expect(page.locator("#reader [data-open-settings]")).toBeVisible();
});

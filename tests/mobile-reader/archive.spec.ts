import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

const report = "tests/fixtures/operations-synthetic.pdf";
const input = "#file-input";
async function openPage(page: Page) {
  await page.setViewportSize({ width: 382, height: 580 });
  await page.goto("/");
  await page.waitForSelector("#archive-open");
}
async function archive(page: Page, path: string) {
  await page.click("#archive-open");
  await page.click("#archive-create");
  const download = page.waitForEvent("download");
  await page.click("#archive-download");
  await (await download).saveAs(path);
  await page.click("#archive-close");
}
async function recover(page: Page, file: string | Buffer) {
  await page.click("#archive-open");
  await page.locator("#archive-file").setInputFiles(typeof file === "string" ? file :
    { name: "test.mdreader", mimeType: "application/octet-stream", buffer: file });
  await page.click("#archive-apply");
}
async function ready(page: Page, number: number) {
  await expect(page.locator("#paper-page")).toHaveValue(String(number));
  await expect(page.locator("#paper-status")).toBeEmpty();
  await expect(page.locator("#paper-canvas")).toBeVisible();
}
async function colors(page: Page) {
  // Dark blue top strip, blue horizontal bar and orange vertical bar.
  const pixels = await page.locator("#paper-canvas").evaluate((el: HTMLCanvasElement) => {
    const ctx = el.getContext("2d")!;
    return [[.8,.05],[.2,.39],[.665,.59]].map(([x,y]) =>
      Array.from(ctx.getImageData(el.width * x, el.height * y, 1, 1).data).slice(0, 3));
  });
  const expected = [[17,46,72],[23,117,185],[231,104,63]];
  pixels.forEach((rgb,i) => rgb.forEach((value,j) => expect(Math.abs(value - expected[i][j])).toBeLessThan(5)));
}

test("color PDF keeps its layout, page, zoom and text handoff through a backup", async ({ page, browser }, info) => {
  await openPage(page);
  await page.locator(input).setInputFiles(report);
  await ready(page, 1);
  await colors(page);
  await page.fill("#paper-page", "6");
  await page.press("#paper-page", "Enter");
  await ready(page, 6);
  await page.click("#paper-plus");
  await page.click("#paper-plus");
  await page.setViewportSize({ width: 669, height: 867 });
  await expect.poll(() => page.locator("#paper-canvas").evaluate(c => c.getBoundingClientRect().width)).toBeGreaterThan(1200);
  await page.reload();
  await ready(page, 6);
  await expect(page.locator("#paper-fit")).toHaveText("200%");
  await page.click("#paper-text");
  await page.click("#quick-open");
  await expect(page.locator(".overlay .context")).toContainText("06");
  await page.click("[data-action=close]");
  await page.click("#pdf-open");
  await ready(page, 6);
  await page.click("#paper-next");
  await ready(page, 7);
  await page.click("#paper-back");
  const path = info.outputPath("reports.mdreader");
  await archive(page, path);
  const target = await browser.newPage({ baseURL: info.project.use.baseURL });
  try {
    await openPage(target);
    await recover(target, path);
    await expect(target.locator("#archive-status")).toContainText("Restauración completa");
    await target.click("#archive-close");
    await target.click(".recent-item");
    await ready(target, 7);
    await target.click("#paper-prev");
    await ready(target, 6);
    await colors(target);
  } finally { await target.close(); }
});

test("scanned page survives closing and reopening without a fake text layer", async ({ page }) => {
  await openPage(page);
  await page.setViewportSize({ width: 320, height: 560 });
  await page.locator(input).setInputFiles("tests/fixtures/image-only-synthetic.pdf");
  await ready(page, 1);
  await expect(page.locator("#paper-text")).toBeHidden();
  expect(await page.locator("#paper").evaluate(el => el.scrollWidth)).toBe(320);
  await page.click("#paper-back");
  await page.click(".recent-item");
  await ready(page, 1);
  expect(await page.locator("#paper-canvas").evaluate((c: HTMLCanvasElement) =>
    c.getContext("2d")!.getImageData(c.width / 2, c.height / 2, 1, 1).data[2])).toBe(192);
});

test("daily streak across year boundary, calendar, editable goals and monthly completions", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 0, 2, 12));
  await openPage(page);
  await page.locator(input).setInputFiles("tests/fixtures/las-cartas.epub");
  await page.click("#back");
  await page.evaluate(() => {
    const entry = { seconds: 630, quick: 10, words: 2100 };
    localStorage.setItem("md-reader-stats-2025-12", JSON.stringify({ 30:entry,31:entry }));
    localStorage.setItem("md-reader-stats-2026-1", JSON.stringify({ 1:entry }));
  });
  async function goals() { await page.click("#stats-open"); await page.click("#show-goals"); }
  await goals();
  await expect(page.locator("#streak")).toHaveText("3 días seguidos");
  await page.click("#targets summary");
  await page.fill("#target-books", "4");
  await page.fill("#target-minutes", "10");
  await page.click("#targets-form button");
  await page.click("#finished summary");
  await page.check("#finished input");
  await expect(page.locator("#books-label")).toHaveText("1 / 4");
  await page.click("#month-prev");
  await expect(page.locator("#books-label")).toHaveText("0 / 4");
  await page.locator("#calendar button").last().click();
  await expect(page.locator("#day-info")).toContainText("31 de diciembre · 10 min");
  await page.reload();
  await goals();
  await expect(page.locator("#books-label")).toHaveText("1 / 4");
  await expect(page.locator("#calendar button").first()).toHaveAttribute("data-level","4");
  await page.click("#finished summary");
  await page.uncheck("#finished input");
  await expect(page.locator("#books-label")).toHaveText("0 / 4");
});

test("restore notes and settings, reject corrupt bytes and preserve newer local reading", async ({ page, browser }, info) => {
  await openPage(page);
  await page.locator(input).setInputFiles("tests/fixtures/las-cartas.epub");
  await page.click("#reader [data-open-themes]");
  await page.click("[data-theme-option=sepia]");
  await page.click("#settings .wide");
  await page.click("#next-page");
  await page.locator("#content p").nth(2).evaluate(p => {
    const r = new Range();
    r.selectNodeContents(p);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(r);
  });
  await page.click("#mark-selection");
  await page.fill("#annotation-text", "Nota de prueba");
  await page.click("#annotation-save");
  await page.click("#back");
  await page.evaluate(() => {
    localStorage.setItem("md-reader-goals", JSON.stringify({minutes:30,books:3}));
    localStorage.setItem("md-reader-stats-2026-1", JSON.stringify({ 1:{words:250,seconds:60,quick:5} }));
    localStorage.setItem("unrelated", "do-not-export");
  });
  await page.locator(input).setInputFiles("tests/fixtures/image-only-synthetic.pdf");
  await ready(page, 1);
  await page.click("#paper-back");
  const path = info.outputPath("backup.mdreader");
  await archive(page, path);
  const bytes = readFileSync(path);
  expect(bytes.includes("do-not-export")).toBe(false);
  bytes[bytes.length - 1] ^= 1;
  const target = await browser.newPage({ baseURL: info.project.use.baseURL });
  try {
    await openPage(target);
    await recover(target, bytes);
    await expect(target.locator("#archive-status")).toContainText("no válida");
    await target.click("#archive-close");
    await target.reload();
    await expect(target.locator(".recent-item")).toHaveCount(0);
    expect(await target.evaluate(() => localStorage.getItem("md-reader-goals"))).toBeNull();
    await recover(target, path);
    await expect(target.locator("#archive-status")).toContainText("Lecturas añadidas 2 · Subrayados añadidos 1");
    await target.click("#archive-close");
    await expect(target.locator("html")).toHaveAttribute("data-theme","sepia");
    expect(await target.evaluate(() => JSON.parse(localStorage.getItem("md-reader-goals")!))).toEqual({minutes:30,books:3});
    await target.locator(".recent-item").filter({hasText:"Las cartas"}).click();
    await target.click("#next-page");
    const saved = await target.innerText("#page-number");
    await target.click("#back");
    await target.click("#home [data-open-themes]");
    await target.click("[data-theme-option=dark]");
    await target.click("#settings .wide");
    await target.evaluate(() => localStorage.setItem("md-reader-stats-2026-1", JSON.stringify({ 1:{words:350,seconds:90,quick:5} })));
    await recover(target, path);
    await expect(target.locator("#archive-status")).toContainText("Lecturas añadidas 0 · Subrayados añadidos 0");
    await target.click("#archive-close");
    await target.reload();
    await expect(target.locator("html")).toHaveAttribute("data-theme","dark");
    expect(await target.evaluate(() => JSON.parse(localStorage.getItem("md-reader-stats-2026-1")!)[1].seconds)).toBe(90);
    await target.click("#home [data-notebook]");
    await expect(target.locator("#clips li")).toHaveText(/Nota de prueba/);
    await target.click("#notebook .wide");
    await target.click("#continue-list .recent-item");
    await expect(target.locator("#page-number")).toHaveText(saved);
  } finally { await target.close(); }
});

test("pen and marker stay attached to their PDF page through zoom, rotation and restore", async ({page, browser, browserName}, info) => {
  await openPage(page);
  await page.locator(input).setInputFiles(report);
  await ready(page, 1);
  await page.click("#ink-open");
  const layer = page.locator("#paper-ink");
  const lines = layer.locator("polyline");
  const rect = (await layer.boundingBox())!;
  const x = rect.x + rect.width * .15, y = rect.y + rect.height * .45;
  if (browserName === "chromium") {
    const dev = await page.context().newCDPSession(page);
    await dev.send("Emulation.setTouchEmulationEnabled", {enabled:true});
    await dev.send("Input.dispatchTouchEvent", {type:"touchStart",touchPoints:[{x,y}]});
    for (let i=1;i<=8;i++) {
      await dev.send("Input.dispatchTouchEvent", {type:"touchMove",touchPoints:[{x:x+i*18,y:y-i}]});
    }
    await dev.send("Input.dispatchTouchEvent", {type:"touchEnd",touchPoints:[]});
    await dev.detach();
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x+140,y-10,{steps:10});
    await page.mouse.up();
    await page.touchscreen.tap(x+15,y+15);
    await expect(lines).toHaveCount(2);
    await page.click("#ink-undo");
  }
  await expect(lines).toHaveCount(1);
  await expect(lines.first()).toHaveAttribute("stroke","#e12834");
  const points = (await lines.first().getAttribute("points"))!;
  expect(points.split(" ").length).toBeGreaterThan(4);
  await page.click('[data-pen="marker"]');
  await page.mouse.move(x+5,y+30);
  await page.mouse.down();
  await page.mouse.move(x+90,y+30,{steps:5});
  await page.mouse.up();
  await expect(lines).toHaveCount(2);
  await expect(lines.last()).toHaveAttribute("stroke","#ffde00");
  await page.click("#ink-close");
  await page.click("#paper-next");
  await ready(page,2);
  await expect(lines).toHaveCount(0);
  await page.click("#paper-prev");
  await ready(page,1);
  await page.click("#paper-plus");
  await page.setViewportSize({width:750,height:460});
  await expect.poll(() => layer.evaluate(el => el.getBoundingClientRect().width)).toBeGreaterThan(700);
  await expect(lines.first()).toHaveAttribute("points",points);
  await page.reload();
  await ready(page,1);
  await expect(lines).toHaveCount(2);
  await page.click("#paper-back");
  const path = info.outputPath("ink.mdreader");
  await archive(page,path);
  const target = await browser.newPage({baseURL:info.project.use.baseURL});
  try {
    await openPage(target);
    for(let i=0;i<2;i++) {
      await recover(target,path);
      await expect(target.locator("#archive-status")).toContainText("Restauración completa");
      await target.click("#archive-close");
    }
    await target.click(".recent-item");
    await ready(target,1);
    await expect(target.locator("#paper-ink polyline")).toHaveCount(2);
    await expect(target.locator("#paper-ink polyline").first()).toHaveAttribute("points",points);
  } finally { await target.close(); }
});

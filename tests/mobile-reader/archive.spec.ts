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

test("word highlights follow three rows of one column, survive zoom, reload and backup", async ({ page, browser, browserName }, info) => {
  await openPage(page);
  await page.locator(input).setInputFiles("tests/fixtures/reading-columns.pdf");
  await ready(page, 1);
  await expect(page.locator("#paper-share")).toBeHidden();
  await page.click("#ink-open");
  await page.click("#ink-highlight");
  const layer = page.locator("#paper-ink");
  const bands = layer.locator("path");
  const rect = (await layer.boundingBox())!;
  const points = [[73,253], [160,251], [236,257], [180,276], [145,300]]
    .map(([x,y]) => ({ x: rect.x + x * rect.width / 600, y: rect.y + y * rect.height / 760 }));
  async function drag(path: typeof points) {
    if (browserName === "chromium") {
      const dev = await page.context().newCDPSession(page);
      await dev.send("Emulation.setTouchEmulationEnabled", { enabled: true });
      await dev.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [path[0]] });
      for (const point of path.slice(1)) await dev.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [point] });
      await dev.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await dev.detach();
    } else {
      await page.mouse.move(path[0].x, path[0].y);
      await page.mouse.down();
      for (const point of path.slice(1)) await page.mouse.move(point.x, point.y, { steps: 4 });
      await page.mouse.up();
    }
  }
  await drag(points);
  await expect(bands).toHaveCount(1);
  const d = (await bands.getAttribute("d"))!;
  const rows = [...d.matchAll(/M(\d+) (\d+)H(\d+)V(\d+)H(\d+)Z/g)].map(match => match.slice(1).map(Number));
  expect(rows).toHaveLength(3);
  rows.forEach(([left, top, right, bottom, back], i) => {
    expect(back).toBe(left);
    expect(right).toBeLessThan(5000);
    expect(Math.abs(top - (3256 + i * 316))).toBeLessThan(45);
    expect(bottom - top).toBeGreaterThan(150);
  });
  expect(rows[0][0]).toBeGreaterThan(rows[1][0]);
  expect(rows[2][2]).toBeLessThan(rows[1][2]);
  await page.click("#ink-undo");
  await expect(bands).toHaveCount(0);
  await drag(points.reverse());
  await expect(bands).toHaveAttribute("d", d);
  await page.click("#paper-next");
  await ready(page, 2);
  await expect(page.locator("#ink-highlight")).toBeDisabled();
  await expect(page.locator("[data-pen=marker]")).toBeEnabled();
  await expect(bands).toHaveCount(0);
  await page.click("#paper-prev");
  await ready(page, 1);
  await page.click("#paper-plus");
  await expect(page.locator("#paper-fit")).toHaveText("150%");
  await expect(bands).toHaveAttribute("d", d);
  await page.reload();
  await ready(page, 1);
  await expect(bands).toHaveAttribute("d", d);
  await page.click("#paper-back");
  const path = info.outputPath("lines.mdreader");
  await archive(page, path);
  const target = await browser.newPage({ baseURL: info.project.use.baseURL });
  try {
    await openPage(target);
    await recover(target, path);
    await expect(target.locator("#archive-status")).toContainText("Restauración completa");
    await target.click("#archive-close");
    await target.click(".recent-item");
    await ready(target, 1);
    await expect(target.locator("#paper-ink path")).toHaveAttribute("d", d);
  } finally { await target.close(); }
});

test("PDF margin taps turn only at fit zoom with the pen closed, and reimport opens the original", async ({ page, browserName }) => {
  await openPage(page);
  await page.locator(input).setInputFiles(report);
  await ready(page, 1);
  const tap = (x: number) => browserName === "webkit" ? page.touchscreen.tap(x, 270) : page.mouse.click(x, 270);
  await tap(372);
  await ready(page, 2);
  await tap(10);
  await ready(page, 1);
  await page.click("#ink-open");
  await tap(308);
  await expect(page.locator("#paper-ink polyline")).toHaveCount(1);
  await ready(page, 1);
  await page.click("#ink-close");
  await page.dblclick("#paper-canvas");
  await expect(page.locator("#paper-fit")).toHaveText("300%");
  await ready(page, 1);
  await tap(305);
  await ready(page, 1);
  await page.click("#paper-fit");
  await ready(page, 1);
  await page.click("#paper-text");
  await expect(page.locator("#pdf-open")).toBeVisible();
  await page.click("#back");
  await page.locator(input).setInputFiles(report);
  await ready(page, 1);
  await expect(page.locator("#paper-ink polyline")).toHaveCount(1);
  await page.click("#paper-back");
  await expect(page.locator(".recent-item")).toHaveCount(1);
});

test("PDF focus hides controls, expands the sheet, turns and restores without clipping content", async ({ page, browserName }) => {
  await openPage(page);
  await page.setViewportSize({width:450,height:640});
  await page.evaluate(() => {
    document.documentElement.style.setProperty("--safe-top","54px");
    document.documentElement.style.setProperty("--safe-bottom","16px");
  });
  const tap = (x: number) => browserName === "webkit" ? page.touchscreen.tap(x,300) : page.mouse.click(x,300);
  const canvas = page.locator("#paper-canvas");
  const controls = page.locator("#paper-heading, #paper footer, #ink-tools");
  await page.locator(input).setInputFiles("tests/fixtures/reading-columns.pdf");
  await ready(page,1);
  const width = (await canvas.boundingBox())!.width;
  await page.click("#paper-focus");
  await ready(page,1);
  await expect(page.locator("#paper.focused")).toBeVisible();
  expect(await controls.evaluateAll(els => els.every(el => !el.getClientRects().length))).toBe(true);
  const sheet = (await canvas.boundingBox())!;
  expect(sheet.width).toBeGreaterThan(width * 1.25);
  // Known limits of the heading, chart and footnote in this synthetic PDF.
  expect(sheet.x + sheet.width * 42/600).toBeGreaterThan(0);
  expect(sheet.x + sheet.width * 558/600).toBeLessThan(450);
  expect(sheet.y + sheet.height * 54/760).toBeGreaterThan(54);
  expect(sheet.y + sheet.height * 700/760).toBeLessThan(624);
  await tap(430);
  await ready(page,2);
  await page.reload();
  await ready(page,2);
  await expect(page.locator("#paper.focused")).toBeVisible();
  await tap(18);
  await ready(page,1);
  await tap(225);
  await expect(page.locator("#paper-focus")).toBeVisible();
  await ready(page,1);
  await tap(225);
  await expect(page.locator("#paper.focused")).toBeVisible();
  await ready(page,1);
  await page.keyboard.press("Escape");
  await expect(page.locator("#paper-heading")).toBeVisible();
  await ready(page,1);
  await page.dblclick("#paper-canvas");
  await expect(page.locator("#paper-fit")).toHaveText("300%");
  await ready(page,1);
  await page.click("#paper-focus");
  await expect(page.locator("#paper.focused")).toBeVisible();
  await ready(page,1);
  await page.setViewportSize({width:800,height:450});
  await expect.poll(async () => (await canvas.boundingBox())!.width).toBeLessThan(400);
  await expect(page.locator("#paper.focused")).toBeVisible();
});

test("focus preserves edge ink, a full-bleed chart and the exit by center tap", async ({page}) => {
  await openPage(page);
  await page.locator(input).setInputFiles(report);
  await ready(page,1);
  await page.click("#ink-open");
  const bounds = (await page.locator("#paper-ink").boundingBox())!;
  await page.mouse.click(bounds.x+4,bounds.y+6);
  await expect(page.locator("#paper-ink polyline")).toHaveCount(1);
  await page.click("#ink-close");
  await page.click("#paper-focus");
  await ready(page,1);
  await colors(page);
  const sheet = (await page.locator("#paper-canvas").boundingBox())!;
  expect(sheet.x).toBeGreaterThanOrEqual(0);
  await expect(page.locator("#paper-ink polyline")).toHaveCount(1);
  await page.click("#paper-canvas");
  await expect(page.locator("#paper-heading")).toBeVisible();
  await page.click("#ink-open");
  await page.click("#ink-undo");
  await expect(page.locator("#paper-ink polyline")).toHaveCount(0);
  await page.click("#ink-close");
  await page.click("#paper-focus");
  await ready(page,1);
  await colors(page);
  expect((await page.locator("#paper-canvas").boundingBox())!.x).toBeGreaterThanOrEqual(0);
});

test("Bio on the original PDF preserves the picture, fraction, ink and reading position", async ({ page }) => {
  await openPage(page);
  await page.setViewportSize({ width: 320, height: 560 });
  await page.locator(input).setInputFiles("tests/fixtures/bio-waves.pdf");
  await ready(page, 1);
  const bio = page.locator("#paper-bio");
  const canvas = page.locator("#paper-canvas");
  const pixels = () => canvas.evaluate(async (el: HTMLCanvasElement) => {
    // Fixture is 400 x 560 points. Hash every RGBA byte in each region.
    const ctx = el.getContext("2d")!;
    const hash = async (x: number, y: number, w: number, h: number) => {
      const bytes = ctx.getImageData(x * el.width/400, y * el.height/560, w * el.width/400, h * el.height/560).data;
      return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
    };
    return {
      prefix: await hash(24, 98, 26, 18), suffix: await hash(69, 98, 19, 18),
      picture: await hash(20, 170, 360, 126), fraction: await hash(20, 392, 360, 80),
      page: await hash(0, 0, 400, 560)
    };
  });
  const original = await pixels();
  await bio.click();
  await ready(page, 1);
  await expect(bio).toHaveAttribute("aria-pressed", "true");
  const on = await pixels();
  expect(on.prefix).not.toEqual(original.prefix);
  expect(on.suffix).toEqual(original.suffix);
  expect(on.picture).toEqual(original.picture);
  expect(on.fraction).toEqual(original.fraction);
  expect(await page.locator("#paper").evaluate(el => el.scrollWidth)).toBe(320);
  await page.click("#ink-open");
  await page.click("#ink-highlight");
  const rect = (await canvas.boundingBox())!;
  await page.mouse.click(rect.x + rect.width * .1, rect.y + rect.height * 108/560);
  const mark = page.locator("#paper-ink path");
  await expect(mark).toBeVisible();
  const band = await mark.getAttribute("d");
  await page.click("#ink-close");
  await page.click("#paper-focus");
  await expect(page.locator("#paper-heading")).toBeHidden();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#paper-page")).toHaveValue("2");
  await page.keyboard.press("Escape");
  await ready(page, 2);
  await expect(bio).toBeHidden();
  await page.click("#paper-prev");
  await ready(page, 1);
  await page.reload();
  await ready(page, 1);
  await expect(bio).toHaveAttribute("aria-pressed", "true");
  expect(await pixels()).toEqual(on);
  await expect(mark).toHaveAttribute("d", band!);
  await bio.click();
  await ready(page, 1);
  expect(await pixels()).toEqual(original);
  await page.click("#paper-text");
  await page.click("#bionic-toggle");
  await page.click("#pdf-open");
  await ready(page, 1);
  expect(await pixels()).toEqual(on);
  await page.click("#paper-plus");
  await ready(page, 1);
  await bio.click();
  await ready(page, 1);
  await expect(page.locator("#paper-fit")).toHaveText("150%");
});

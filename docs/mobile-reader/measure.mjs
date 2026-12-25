// Run against a local static build. Time the handlers, excluding browser startup,
// navigation and page paint. A fresh browser context prevents a cached SW.
import { webkit, devices } from "playwright";
import { fileURLToPath } from "node:url";

const fixture = fileURLToPath(new URL("../../tests/fixtures/las-cartas.epub", import.meta.url));
const [url, label, profile] = process.argv.slice(2);
if ((profile && profile !== "duo") || !/^http:\/\/(?:127\.0\.0\.1|localhost):\d+\/?$/u.test(url) || !["before", "after"].includes(label)) {
  throw new Error("Usage: node docs/mobile-reader/measure.mjs http://127.0.0.1:8787 after [duo]");
}
const duo = profile === "duo";
const browser = await webkit.launch({ executablePath: process.env.PW_WEBKIT_PATH });
try {
  const device = duo ? { isMobile: true, hasTouch: true, viewport: { width: 382, height: 580 } } : devices["iPhone 15"];
  const page = await browser.newPage({ ...device, serviceWorkers: "block", deviceScaleFactor: 1 });
  const shot = (name) => page.screenshot({ path: `tmp/${duo ? "duo/" : ""}${label}-${name}.png` });
  // The historical comparison measures the continuous view.
  await page.addInitScript(() => localStorage.setItem("md-reader-settings", JSON.stringify({ flow: "scroll" })));
  await page.goto(url);
  await page.locator("#file-input").setInputFiles(fixture);
  await page.waitForSelector("#content p");
  await page.evaluate(() => document.fonts.ready);
  await shot("book");
  const top = () => page.locator("#content p").evaluateAll((blocks) => {
    const edge = document.querySelector(".reader-bar").getBoundingClientRect().bottom + 4;
    return blocks.findIndex((block) => block.getBoundingClientRect().bottom > edge);
  });
  await page.locator("#content p").nth(80).evaluate((p) => p.scrollIntoView());
  console.log("Paragraph index", await top());
  await page.click("#reader [data-open-settings]");
  await shot("settings");
  for (let i = 0; i < 4; i++) await page.click("[data-setting=bigger]");
  await page.click("#settings .wide");
  console.log("After resizing", await top());
  await page.click("#back");
  await page.click(".recent-item");
  await page.waitForSelector("#content p");
  console.log("After reopening", await top());
  await page.evaluate(() => scrollTo(0, 0));
  console.log(await page.evaluate(() => {
    const results = [];
    for (let i = 0; i < 3; i++) {
      window.scrollTo(0, 0);
      const open = performance.now();
      document.getElementById("quick-open").click();
      const shadow = document.getElementById("mdr-quickread-host").shadowRoot;
      const start = performance.now();
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
      const end = performance.now();
      results.push({ openMs: start - open, stepMs: end - start, word: shadow.querySelector(".word").textContent });
      shadow.querySelector("[data-action=close]").click();
    }
    return results;
  }));
  if (label === "after") {
    for (const name of ["sepia", "dark"]) {
      await page.click("#reader [data-open-settings]");
      if (name === "sepia") {
        for (let i = 0; i < 4; i++) await page.click("[data-setting=smaller]");
      }
      await page.click(`[data-theme-option="${name}"]`);
      await page.click("#settings .wide");
      await page.evaluate(() => scrollTo(0, 0));
      await page.click("#quiet");
      await shot(name);
      await page.keyboard.press("Escape");
    }
  }
} finally {
  await browser.close();
}

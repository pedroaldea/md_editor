// Local Playwright check. WebKit's public Safari 27.1 dimensions are inputs,
// not a device preset. Only Chromium supports overriding env() via CDP.
import { chromium, webkit } from "playwright";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const url = process.argv[2];
assert.match(url, /^http:\/\/(127\.0\.0\.1|localhost):\d+\/$/);
const fixture = fileURLToPath(new URL("../../tests/fixtures/las-cartas.epub", import.meta.url));
const compact = [2, 0, 34, 0];
const safari = [
  [382, 580], [382, 618], [594, 368], [594, 406],
  [669, 867, compact], [669, 902, compact], [951, 585, compact], [951, 620, compact],
  [385, 571, compact], [385, 609, compact],
];
// Stress cases, not measurements of iOS standalone or Chrome on iOS.
const extra = [
  [466, 678, [0, 84, 34, 0]], [678, 466, [0, 0, 34, 84]],
  [669, 951, [82, 0, 34, 0]], [951, 669, [0, 84, 34, 0]],
  [678, 340], [951, 543], [669, 825], [466, 498],
];
const shot = (page, name) => page.screenshot({path: 'tmp/duo/' + name + '.png', animations: "disabled"});
const inspect = async (page, selector, safe, vertical = true) => {
  const result = await page.locator(selector).evaluateAll((els, {safe: [t,r,b,l], vertical}) => {
    const bad = [];
    if (document.documentElement.scrollWidth > innerWidth) bad.push("horizontal overflow");
    for (const el of els) {
      const rect = el.getBoundingClientRect();
      if (rect.left < l - 1 || rect.right > innerWidth - r + 1 ||
          (vertical && (rect.top < t - 1 || rect.bottom > innerHeight - b + 1))) {
        bad.push([el.id || el.className || el.dataset.action, rect.toJSON()]);
      }
    }
    return { count: els.length, bad };
  }, {safe, vertical});
  assert(result.count > 0, selector);
  assert.deepEqual(result.bad, [], selector + " " + JSON.stringify(result.bad));
};

async function run(page, name, sizes) {
  console.log(name, page.context().browser()?.version());
  page.setDefaultTimeout(12000);
  const cdp = name === "webkit" ? null : await page.context().newCDPSession(page);
  let anchor;
  for (const [width, height, insets] of sizes) {
    const safe = (cdp && insets) || [0,0,0,0];
    const [top, right, bottom, left] = safe;
    const label = name + "-" + width + "x" + height;
    await page.setViewportSize({ width, height });
    if (cdp) await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: {top, right, bottom, left} });
    if (!anchor) await page.goto(url);
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    assert.deepEqual(await page.evaluate(() => {
      const style = getComputedStyle(document.body);
      return [innerWidth, innerHeight, ...["top","right","bottom","left"].map(side => parseFloat(style.getPropertyValue("--safe-" + side)))];
    }), [width,height,...safe]);
    if (name === "installed") assert(await page.evaluate(() => matchMedia("(display-mode: standalone)").matches));
    if (!anchor) {
      await inspect(page, "#link-form, .big-button", safe, false);
      await page.locator("#file-input").setInputFiles(fixture);
      await page.waitForSelector("#content p");
      await page.evaluate(() => document.fonts.ready);
    }
    await inspect(page, ".page-window, #prev-page, #next-page", safe);
    assert(await page.evaluate(() => scrollY === 0 && document.documentElement.scrollHeight === innerHeight));
    await inspect(page, ".reader-bar button:visible, .reader-dock button:visible", safe);
    await shot(page, label);
    await page.click("#reader [data-open-settings]");
    await inspect(page, "#settings", safe);
    assert(await page.locator("#settings").evaluate(el => el.scrollWidth <= el.clientWidth));
    if (!anchor) await shot(page, label + "-settings");
    await page.click("#settings .wide");
    await page.click("#toc-open");
    await inspect(page, "#toc", safe);
    await page.keyboard.press("Escape");
    if (!anchor) {
      await page.click("#next-page");
      await page.keyboard.press("ArrowRight");
    }
    if (name === "installed") {
      await page.click("#quiet");
      await shot(page, label + "-quiet");
      await page.keyboard.press("Escape");
    }
    await page.click("#quick-open");
    await inspect(page, ".overlay button, .overlay input, .overlay .word", safe);
    const position = await page.locator(".overlay").evaluate(el =>
      [el.querySelector(".word").textContent, el.querySelector(".context").textContent]);
    assert(position[0] && position[1]);
    anchor ??= position;
    assert.deepEqual(position, anchor);
    await shot(page, label + "-quick");
    await page.click("[data-action=close]");
    console.log(label, "safe", safe.join("/"), "OK", position[0]);
  }
  return anchor;
}

for (const type of [webkit, chromium]) {
  const browser = await type.launch(type === webkit ? {executablePath: process.env.PW_WEBKIT_PATH} : {});
  try {
    const page = await browser.newPage({isMobile:true, hasTouch:true, serviceWorkers:"block", reducedMotion:"reduce"});
    await run(page, type.name(), [...safari, ...extra]);
  } finally {
    await browser.close();
  }
}

// Use full Chromium in an isolated temporary user profile. No display-mode override.
const context = await chromium.launchPersistentContext("", { channel: "chromium", viewport: null });
try {
  const tab = context.pages()[0];
  await tab.goto(url);
  await tab.evaluate(async () => { await navigator.serviceWorker.ready; });
  const cdp = await context.newCDPSession(tab);
  const app = {manifestId: url};
  await cdp.send("PWA.install", {...app, installUrlOrBundleUrl:url});
  try {
    await cdp.send("PWA.changeAppUserSettings", {...app, displayMode:"standalone"});
    const opened = context.waitForEvent("page");
    await cdp.send("PWA.launch", app);
    const page = await opened;
    await page.waitForURL(url);
    const anchor = await run(page, "installed", extra.slice(0,4));
    await page.click("#back");
    await context.setOffline(true);
    await page.reload();
    assert(await page.evaluate(() => !navigator.onLine && matchMedia("(display-mode: standalone)").matches && !!navigator.serviceWorker.controller));
    await page.locator(".recent-item").first().click();
    await page.click("#quick-open");
    assert.equal(await page.locator(".overlay .word").textContent(), anchor[0]);
    assert.equal(await page.locator(".overlay .context").textContent(), anchor[1]);
    console.log("standalone offline reload, word and sentence OK");
  } finally {
    await cdp.send("PWA.uninstall", app);
  }
} finally {
  await context.close();
}

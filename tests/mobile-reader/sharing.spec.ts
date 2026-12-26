import { expect, test } from "@playwright/test";

test("share target keeps nested punctuation, source links, title and first Quick Read word", async ({ page }) => {
  const url = "https://revista.example/mar_(costa)?via=abc&b=4";
  let requested: string | null = null;
  await page.route("**/api/fetch?*", route => {
    requested = new URL(route.request().url()).searchParams.get("url");
    return route.fulfill({ json: { url: requested, contentType: "text/html",
      body: `<article><h1>El pulso del océano</h1><p>${"Al amanecer la luz alcanza el faro. ".repeat(9)}
        <a href="/siguiente">Ver observaciones</a></p></article>` } });
  });
  await page.goto("/?text=" + encodeURIComponent("Lee «El pulso» (" + url + ")."));
  await expect(page.locator(".article-heading")).toHaveAccessibleName("El pulso del océano");
  expect(requested).toBe(url);
  expect(new URL(page.url()).search).toBe("");
  await expect(page.locator("#content a")).toHaveAttribute("href", "https://revista.example/siguiente");
  await page.evaluate(() => {
    Object.defineProperty(navigator, "share", {
      configurable: true, value: (data: ShareData) => { document.body.dataset.shared = JSON.stringify(data); }
    });
  });
  await page.click("#share-link");
  expect(JSON.parse((await page.getAttribute("body", "data-shared"))!)).toEqual({ title: "El pulso del océano", url });
  await page.click("#quick-open");
  await expect(page.locator(".overlay .word")).toHaveText("Al");
});

test("a failed shortcut can retry, open a linked PDF and copy its original link", async ({ page }) => {
  const url = "https://revista.example/report.pdf?id=2&v=1";
  let attempts = 0;
  let accept: string | undefined;
  await page.route("**/api/fetch?*", route => {
    accept = route.request().headers().accept;
    if (!attempts++) return route.fulfill({ status: 502, json: { error: "Sin conexión" } });
    return route.fulfill({ path: "tests/fixtures/reading-columns.pdf", contentType: "application/pdf" });
  });
  await page.setViewportSize({ width: 320, height: 560 });
  await page.goto("/?url=" + encodeURIComponent(url));
  await expect(page.locator("#link-recovery")).toBeVisible();
  await expect(page.locator("#link-recovery")).toHaveAttribute("href", url);
  await expect(page.locator("#link-input")).toHaveValue(url);
  await page.click("#link-form .primary");
  await expect(page.locator("#paper-canvas")).toBeVisible();
  expect(accept).toContain("application/pdf");
  await page.evaluate(() => {
    Object.defineProperty(navigator, "share", { value: undefined });
    Object.defineProperty(navigator, "clipboard", { value: {
      writeText: (copied: string) => { document.body.dataset.copied = copied; }
    } });
  });
  await page.click("#paper-share");
  await expect(page.locator("#share-address")).toHaveValue(url);
  await page.click("#copy-source");
  await expect(page.locator("body")).toHaveAttribute("data-copied", url);
  await page.click("#share-options .wide");
  await page.click("#ink-open");
  await expect(page.locator("#ink-highlight")).toBeEnabled();
  expect(await page.locator("#paper").evaluate(el => el.scrollWidth)).toBe(320);
});

test("clipboard sharing picks up the URL and reopens the same saved article", async ({ page }) => {
  const url = "https://diario.example/2026/tema?ref=leer%26mar#texto";
  const requests: (string | null)[] = [];
  await page.route("**/api/fetch?*", route => {
    requests.push(new URL(route.request().url()).searchParams.get("url"));
    return route.fulfill({ json: { url, contentType: "text/html",
      body: `<article><h1>Tiempos de lectura</h1><p>${"Un poco cada día. ".repeat(480)}</p></article>` } });
  });
  await page.goto("/");
  await page.evaluate(link => {
    Object.defineProperty(navigator, "clipboard", { value: { readText: () => "Mira esto «" + link + "»." } });
  }, url);
  await page.click("#paste-link");
  await page.click("#next-page");
  const location = await page.innerText("#page-number");
  await page.click("#back");
  await page.waitForSelector("#continue-list .recent-item");
  await page.goto("/?url=" + encodeURIComponent(url));
  await expect(page.locator("#page-number")).toHaveText(location);
  await page.click("#back");
  await expect(page.locator(".recent-item")).toHaveCount(1);
  expect(requests).toEqual([url, url]);
});

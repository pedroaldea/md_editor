import { expect, test, type Page } from "@playwright/test";

const text = async (page: Page, body: string, name = "texto.md") => {
  await page.goto("/");
  await page.locator("#file-input").setInputFiles({ name, mimeType: "text/plain", buffer: Buffer.from(body) });
  await page.waitForSelector("#content p");
  await page.evaluate(() => document.fonts.ready);
};
const find = async (page: Page, query: string) => {
  await page.fill("#lookup-query", query);
  await page.click("#lookup-submit");
};

test("a selected word opens a local definition without sending it or interfering with notes", async ({ page }) => {
  await page.setViewportSize({width:382,height:580});
  await text(page, "Las barcas dormían en el puerto.");
  const requests: string[] = [];
  page.on("request", req => requests.push(new URL(req.url()).pathname + new URL(req.url()).search));
  await page.locator("#content p").evaluate(p => {
    const range = new Range();
    range.setStart(p.firstChild!, 11);
    range.setEnd(p.firstChild!, 18);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
  });
  await expect(page.locator("#mark-selection")).toBeVisible();
  await page.click("#define-selection");
  await expect(page.locator("#lookup-status")).toHaveText("dormían · de dormir");
  await expect(page.locator("#lookup-results")).toContainText("reposo");
  await find(page, "EFIMERO");
  await expect(page.locator("#lookup-results")).toContainText("poco tiempo");
  await find(page, "barcas");
  await expect(page.locator("#lookup-status")).toHaveText("barcas · de barca");
  await find(page, "zzzzzzzzz");
  await expect(page.locator("#lookup-status")).toContainText("Sin definición");
  await find(page, "dos palabras");
  await expect(page.locator("#lookup-status")).toContainText("una sola palabra");
  expect(requests).toEqual(["/es.zip"]);
  await page.click("#lookup-close");
  await expect(page.locator("#page-number")).toHaveText("1 / 1");
});

test("in-book search finds literal phrases across formatting and paragraphs, respects ñ and jumps in Bionic", async ({ page }) => {
  await text(page, "El ano y el año. [a+b]? El faro.\n\nLa **canción** del\n\nmar azul. Una cancio\u0301n.");
  await page.click("#bionic-toggle");
  await page.keyboard.press("Control+f");
  await expect(page.locator("#lookup-query")).toBeFocused();
  await find(page,"ano");
  await expect(page.locator("#lookup-results mark")).toHaveText(["ano"]);
  await find(page,"[a+b]?");
  await expect(page.locator("#lookup-results mark")).toHaveText(["[a+b]?"]);
  await find(page,"cancion");
  await expect(page.locator("#lookup-results mark")).toHaveCount(2);
  await find(page,"CANCION   del mar");
  await expect(page.locator("#lookup-results mark")).toHaveText(["canción del mar"]);
  await page.click("#lookup-results button");
  await expect.poll(() => page.evaluate(() => CSS.highlights.get("found")?.size)).toBe(1);
  await page.click("#quick-open");
  await expect(page.locator(".overlay .word")).toHaveText("canción");
  await page.click("[data-action=close]");
  await page.click("#back");
  await page.click(".recent-item");
  await page.click("#lookup-open");
  await expect(page.locator("#lookup-query")).toHaveValue("");
  await expect(page.locator("#lookup-results")).toBeEmpty();
});

test("page through results, jump into a different chapter and retain position across reload", async ({ page }) => {
  await page.setViewportSize({width:320,height:560});
  const body = Array.from({length: 1000}, (_, i) => `Ruta${i} por la sierra hacia la isla del viento.`).join("\n\n");
  await text(page, body,"Rutas.txt");
  await page.click("#lookup-open");
  await find(page, "isla");
  await expect(page.locator("#lookup-results button")).toHaveCount(24);
  await page.click("#lookup-next");
  await expect(page.locator("#lookup-status")).toHaveText("Coincidencias 25–48");
  await page.click("#lookup-prev");
  await expect(page.locator("#lookup-status")).toHaveText("Coincidencias 1–24");
  await find(page,"Ruta978");
  await expect(page.locator("#lookup-results button")).toHaveCount(1);
  expect(await page.locator("#lookup").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.click("#lookup-results button");
  await expect(page.locator("#chapter-label")).not.toHaveText(/^1 \//);
  await expect(page.locator("#content p").filter({hasText:"Ruta978"})).toBeInViewport();
  await page.reload();
  await page.click("#quick-open");
  await expect(page.locator(".overlay .word")).toHaveText("Ruta978");
});

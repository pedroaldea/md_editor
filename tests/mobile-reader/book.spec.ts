import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

const text = Array.from({length: 1600}, (_, i) => "Viaje" + i).join(" ");
async function read(page: Page) {
  await page.goto("/");
  await page.locator("#file-input").setInputFiles({ name: "Isla.txt", mimeType: "text/plain", buffer: Buffer.from(text) });
  await page.waitForSelector("#content p");
  await page.evaluate(() => document.fonts.ready);
}
const quick = async (page: Page) => {
  await page.click("#quick-open");
  const word = await page.locator(".overlay .word").textContent();
  await page.click("[data-action=close]");
  return word;
};

test("spread turns two leaves and keeps the selected word across folding, font changes and reopening", async ({page}) => {
  await page.setViewportSize({width:951,height:585});
  await read(page);
  await expect(page.locator("#page-number")).toHaveText(/^1 \/ /);
  await page.click("#reader [data-open-settings]");
  await expect(page.getByRole("radio", {name:"Una página"})).toBeChecked();
  await page.getByRole("radio", {name:"Doble"}).click();
  await page.click("#settings .wide");
  await expect(page.locator("#page-number")).toHaveText(/^1–2 \/ /);
  const words = () => page.locator("#content p").evaluate(p => {
    const rect = document.querySelector(".page-window")!.getBoundingClientRect();
    const range = new Range();
    const visible = [];
    for (const match of p.textContent!.matchAll(/Viaje\d+/gu)) {
      range.setStart(p.firstChild!, match.index);
      range.setEnd(p.firstChild!, match.index + match[0].length);
      const bounds = range.getBoundingClientRect();
      if (bounds.left >= rect.left - 1 && bounds.right <= rect.right + 1) visible.push([Number(match[0].slice(5)),bounds.left > innerWidth / 2]);
    }
    return visible;
  });
  const first = await words();
  expect(first.some(w => w[1])).toBe(true);
  await page.click("#next-page");
  await expect(page.locator("#page-number")).toHaveText(/^3–4 \/ /);
  const next = await words();
  expect(next[0][0]).toBe(Number(first.at(-1)![0]) + 1);
  const offset = next.findIndex(w => w[1]) + 3;
  await page.click("#quick-open");
  await page.locator(".overlay .progress").evaluate((input: HTMLInputElement, n) => {
    input.value = String(n);
    input.dispatchEvent(new Event("input"));
  }, Number(next[offset][0]));
  const word = "Viaje" + next[offset][0];
  await expect(page.locator(".overlay .word")).toHaveText(word);
  await page.click("[data-action=close]");
  await page.setViewportSize({width:669,height:867});
  await expect(page.locator(".spread")).toHaveCount(0);
  expect(await quick(page)).toBe(word);
  await page.reload();
  await expect(page.locator("#content p")).toBeVisible();
  await expect(page.locator(".spread")).toHaveCount(0);
  await page.setViewportSize({width:382,height:580});
  await expect(page.locator(".spread")).toHaveCount(0);
  expect(await quick(page)).toBe(word);
  await page.setViewportSize({width:951,height:585});
  await expect(page.locator(".spread")).toHaveCount(1);
  expect(await quick(page)).toBe(word);
  await page.click("#reader [data-open-settings]");
  await page.click('[data-setting="bigger"]');
  await page.getByRole("radio", {name:"Una página"}).click();
  await page.click("#settings .wide");
  await expect(page.locator(".spread")).toHaveCount(0);
  await page.click("#back");
  await page.reload();
  await page.click(".recent-item");
  await expect(page.locator(".spread")).toHaveCount(0);
  expect(await quick(page)).toBe(word);
});

test("legacy automatic spreads stay off in PDF text until explicitly enabled for landscape", async ({page}) => {
  await page.setViewportSize({width:669,height:867});
  await page.addInitScript(() => localStorage.setItem("md-reader-settings",
    JSON.stringify({ spread:true, theme:"dark", readerFontSize:23 })));
  await page.goto("/");
  await page.locator("#file-input").setInputFiles("tests/fixtures/operations-synthetic.pdf");
  await page.click("#paper-text");
  await expect(page.locator("#page-number")).toHaveText(/^1 \/ /);
  await expect(page.locator("html")).toHaveAttribute("data-theme","dark");
  await page.setViewportSize({width:951,height:585});
  await page.click("#reader [data-open-settings]");
  const option = page.getByRole("radio", { name: "Doble" });
  await expect(option).not.toBeChecked();
  await expect(page.locator("#size-value")).toHaveText("23px");
  await page.click('[data-setting="bigger"]');
  await expect(page.locator(".spread")).toHaveCount(0);
  await page.getByRole("radio", {name:"Doble"}).click();
  await page.click("#settings .wide");
  await expect(page.locator(".spread")).toHaveCount(1);
  await page.setViewportSize({width:669,height:867});
  await expect(page.locator(".spread")).toHaveCount(0);
  await page.setViewportSize({width:594,height:368});
  await expect(page.locator(".spread")).toHaveCount(0);
});

test("pace learns from a normal turn, ignoring skims and backwards turns", async ({page}) => {
  await page.setViewportSize({width:382,height:580});
  await read(page);
  await expect(page.locator("#reader-meta")).toContainText("8 min");
  await page.click("#next-page");
  await page.click("#prev-page");
  const pace = () => page.evaluate(() => JSON.parse(localStorage.getItem("md-reader-pace") || "null"));
  expect(await pace()).toBe(null);
  await page.evaluate(() => {
    const now = performance.now.bind(performance);
    performance.now = () => now() + 18000;
  });
  await page.click("#next-page");
  expect((await pace()).samples).toBe(1);
  await page.click("#prev-page");
  expect((await pace()).samples).toBe(1);
  await page.reload();
  expect((await pace()).samples).toBe(1);
});

test("notes survive removing a book, transfer via JSON, merge once and export to Markdown", async ({page, browser}, info) => {
  await page.setViewportSize({width:382,height:580});
  await read(page);
  await page.click("#next-page");
  const word = await quick(page);
  await page.locator("#content p").evaluate((p, start) => {
    const range = new Range();
    const index = p.textContent!.indexOf(start! + " ");
    range.setStart(p.firstChild!, index);
    range.setEnd(p.firstChild!, index + 18);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
  }, word);
  await page.click("#mark-selection");
  await page.fill("#annotation-text","La isla del mapa");
  await page.click(".inks .mint");
  await page.click("#annotation-save");
  const painted = () => page.evaluate(() => CSS.highlights.get("mint")?.size);
  await expect.poll(painted).toBe(1);
  await page.click("#bionic-toggle");
  await expect.poll(painted).toBe(1);
  await page.click("#prev-page");
  await page.click("#reader [data-notebook]");
  await page.getByText("Ir a la cita").click();
  expect(await quick(page)).toBe(word);
  await page.click("#back");
  await page.click(".recent-remove");
  await expect(page.locator(".recent-item")).toHaveCount(0);
  await page.reload();
  await page.click("#home [data-notebook]");
  await expect(page.locator("#clips")).toContainText("La isla del mapa");
  await page.click("#copies summary");
  const download = async (id: string) => {
    const done = page.waitForEvent("download");
    await page.click("#" + id);
    const file = info.outputPath(id);
    await (await done).saveAs(file);
    return file;
  };
  const path = await download("backup");
  expect(readFileSync(path,"utf8")).not.toContain("Viaje1599");
  expect(readFileSync(await download("markdown"),"utf8")).toContain("La isla del mapa");
  const other = await browser.newPage({baseURL:info.project.use.baseURL,serviceWorkers:"block"});
  try {
    await other.goto("/");
    await other.click("#home [data-notebook]");
    await other.click("#copies summary");
    for (const added of [1,0]) {
      await other.locator("#restore").setInputFiles(path);
      await expect(other.locator("#notebook-status")).toContainText("añadidos · " + added);
      await expect(other.locator("#clips li")).toHaveCount(1);
    }
    await other.locator("#restore").setInputFiles({name:"bad.json",mimeType:"application/json",buffer:Buffer.from('{"format":"md-reader-notebook-1","entries":[{}]}')});
    await expect(other.locator("#notebook-status")).toContainText("no válida");
    await expect(other.locator("#clips li")).toHaveCount(1);
    await read(other);
    await expect.poll(() => other.evaluate(() => CSS.highlights.get("mint")?.size)).toBe(1);
  } finally { await other.close(); }
});

test("a thousand saved quotes stay separate from Recents and render in small batches", async ({page}) => {
  await page.setViewportSize({width:320,height:560});
  await page.goto("/");
  const entries = Array.from({length:1000}, (_, i) => ({
    id: "clip:00000000-0000-4000-8000-" + String(i).padStart(12, "0"), book: "text:Isla.txt:Isla",
    title: "Isla", chapter: i, section: "Travesía", offset: 0, quote: "Una barca cruza el puerto al amanecer.",
    note: "Recordar esta escena", created: i, color: "mint"
  }));
  const buffer = Buffer.from(JSON.stringify({format:"md-reader-notebook-1", entries}));
  console.log("Notebook JSON bytes", buffer.length);
  await page.click("#home [data-notebook]");
  await page.click("#copies summary");
  await page.locator("#restore").setInputFiles({name:"notas.json", mimeType:"application/json", buffer});
  await expect(page.locator("#clip-count")).toContainText("1000 citas");
  await expect(page.locator("#clips li")).toHaveCount(40);
  await page.click("#older-next");
  await expect(page.locator("#clip-page")).toHaveText("2 / 25");
  expect(await page.locator("#notebook").evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await page.reload();
  await expect(page.locator(".recent-item")).toHaveCount(0);
  await page.click("#home [data-notebook]");
  await expect(page.locator("#clips li")).toHaveCount(40);
});

test("immediate reload restores this tab, its pending note and the exact paused word without extra history entries", async ({page}) => {
  await page.setViewportSize({width:382,height:580});
  await read(page);
  const length = await page.evaluate(() => history.length);
  await page.evaluate(() => {
    document.getElementById("next-page")!.click();
    location.reload();
  });
  await expect(page.locator("#page-number")).toHaveText(/^2 \//);
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator("#page-number")).toHaveText(/^2 \//);
  const word = await quick(page);
  await page.locator("#content p").evaluate((p, start) => {
    const range = new Range();
    const offset = p.textContent!.indexOf(start! + " ");
    range.setStart(p.firstChild!, offset);
    range.setEnd(p.firstChild!, offset + 18);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
  }, word);
  await page.click("#mark-selection");
  await page.click(".inks .iris");
  await page.fill("#annotation-text","Mi nota sin terminar");
  await page.reload();
  await expect(page.locator("#annotation-text")).toHaveValue("Mi nota sin terminar");
  await expect(page.locator(".iris input")).toBeChecked();
  await page.click("#annotation-save");
  await expect(page.locator("#annotation")).toBeHidden();
  await page.click("#quick-open");
  await page.locator(".overlay .progress").evaluate((input: HTMLInputElement) => {
    input.value = "437";
    input.dispatchEvent(new Event("input"));
  });
  await page.reload();
  await expect(page.locator(".overlay .word")).toHaveText("Viaje437");
  await expect(page.locator("[data-action=play]")).toHaveText("Leer");
  await page.click("[data-action=close]");
  await expect.poll(() => page.evaluate(() => CSS.highlights.get("iris")?.size)).toBe(1);
  expect(await page.evaluate(() => history.length)).toBe(length);
  await page.click("#back");
  await expect(page.locator(".recent-item")).toHaveCount(1);
  await page.reload();
  await expect(page.locator(".recent-item")).toBeVisible();
  await page.click("#home [data-notebook]");
  await expect(page.locator("#clips li")).toHaveCount(1);
  await expect(page.locator("#clips li")).toContainText("Mi nota sin terminar");
});

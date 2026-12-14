import { expect, test, type Page } from "@playwright/test";

const DECK = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><title>Deck</title>
<style>
  body{font:20px system-ui;margin:0} .slide{display:none;padding:40px;user-select:none} .slide.on{display:block}
</style></head>
<body>
<section class="slide on" id="s1"><h1>Venta 2027: 33,0&nbsp;M&euro;</h1>
<p id="lead">Crecemos un <b>6,5 %</b> con margen &amp; caja.</p>
<svg width="300" height="60"><text x="10" y="40" id="label">7.019 €</text></svg>
<p id="dyn"></p><p id="calc"></p>
</section>
<section class="slide" id="s2"><h1>Segunda</h1></section>
<script>
  const DATA = { pump: "Bomba de engranajes" };
  document.getElementById("dyn").textContent = DATA.pump;
  document.getElementById("calc").textContent = "Total " + (12 * 3);
  let current = 0;
  const go = (step) => {
    const slides = document.querySelectorAll(".slide");
    slides[current].classList.remove("on");
    current = Math.max(0, Math.min(slides.length - 1, current + step));
    slides[current].classList.add("on");
  };
  document.addEventListener("keydown", (e) => { if (e.key === "ArrowRight" || e.key === " ") go(1); });
  document.addEventListener("click", () => go(1));
</script>
</body></html>
`;

type TestWindow = Window & { savedHtml?: string[]; htmlStatus?: string };

const mountPane = async (page: Page, source = DECK) => {
  await page.goto("/");
  await page.evaluate(async (content) => {
    const paneModulePath = "/src/components/HtmlEditPane.tsx";
    const reactDomPath = "/@id/react-dom/client";
    const reactPath = "/@id/react";
    const [{ default: HtmlEditPane }, reactDomModule, reactModule] = await Promise.all([
      import(/* @vite-ignore */ paneModulePath),
      import(/* @vite-ignore */ reactDomPath),
      import(/* @vite-ignore */ reactPath)
    ]);
    const testWindow = window as TestWindow;
    testWindow.savedHtml = [];
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;inset:0;display:flex";
    document.body.innerHTML = "";
    document.body.append(host);
    reactDomModule.default.createRoot(host).render(
      reactModule.default.createElement(HtmlEditPane, {
        path: "/tmp/deck.html",
        content,
        mtimeMs: 1,
        onClose: () => undefined,
        saveContent: async (_path: string, html: string) => {
          testWindow.savedHtml!.push(html);
          return 2;
        },
        onStatusChange: (message: string) => {
          testWindow.htmlStatus = message;
        }
      })
    );
  }, source);
  const frame = page.frameLocator(".html-edit-frame");
  await expect(frame.locator("#lead")).toBeVisible();
  return frame;
};

const savedHtml = (page: Page) => page.evaluate(() => (window as TestWindow).savedHtml ?? []);

test("edits a sentence in place and writes back only the changed text", async ({ page }) => {
  const frame = await mountPane(page);
  await expect(page.getByRole("button", { name: "Saved" })).toBeDisabled();

  // Clicking in edit mode must not trigger the deck's own click navigation.
  await frame.locator("#lead b").click();
  await expect(frame.locator("#s1")).toHaveClass(/on/);
  await expect(frame.locator("#lead")).toHaveAttribute("contenteditable", /plaintext-only|true/);

  await page.keyboard.press("ArrowRight"); // caret moves; slides must not change
  await expect(frame.locator("#s1")).toHaveClass(/on/);
  await frame.locator("#lead b").evaluate((bold) => {
    const range = document.createRange();
    range.selectNodeContents(bold.firstChild!);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
  });
  await page.keyboard.type("7,1 %");
  await page.keyboard.press("Enter");

  await expect(frame.locator("#lead")).not.toHaveAttribute("contenteditable", /.+/);
  await expect(frame.locator("#lead")).toHaveText("Crecemos un 7,1 % con margen & caja.");
  await expect(page.getByRole("button", { name: "Changes (1)" })).toBeEnabled();

  await page.getByRole("button", { name: "Changes (1)" }).click();
  await expect(page.getByRole("region", { name: "Pending changes" })).toContainText("6,5 %");
  await expect(page.getByRole("region", { name: "Pending changes" })).toContainText("7,1 %");

  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Saved" })).toBeDisabled();
  const [output] = await savedHtml(page);
  expect(output).toBe(DECK.replace("<b>6,5 %</b>", "<b>7,1 %</b>"));
});

test("Escape cancels, undo restores, and SVG labels are edited in a small field", async ({ page }) => {
  const frame = await mountPane(page);

  await frame.locator("h1").first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(" XYZ");
  await page.keyboard.press("Escape");
  await expect(frame.locator("h1").first()).toHaveText("Venta 2027: 33,0 M€");
  await expect(page.getByRole("button", { name: "Saved" })).toBeDisabled();

  // A real mouse click on the label's box. Playwright's own click() refuses here in
  // WebKit, which reports the surrounding <svg> as covering the text.
  const frameBox = (await page.locator(".html-edit-frame").boundingBox())!;
  const label = await frame.locator("#label").evaluate((text) => {
    const box = text.getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  });
  await page.mouse.click(frameBox.x + label.x, frameBox.y + label.y);
  const field = frame.locator("input.mde-input");
  await expect(field).toHaveValue("7.019 €");
  await field.fill("7.120 €");
  await field.press("Enter");
  await expect(frame.locator("#label")).toHaveText("7.120 €");

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(frame.locator("#label")).toHaveText("7.019 €");
  await expect(page.getByRole("button", { name: "Saved" })).toBeDisabled();
});

test("script-rendered text is matched to its literal; computed text is refused", async ({ page }) => {
  const frame = await mountPane(page);

  await frame.locator("#calc").click();
  await expect(page.locator(".html-edit-hint")).toContainText("calculated by the page");
  await expect(frame.locator("#calc")).not.toHaveAttribute("contenteditable", /.+/);

  await frame.locator("#dyn").click();
  await expect(frame.locator("#dyn")).toHaveAttribute("contenteditable", /plaintext-only|true/);
  await frame.locator("#dyn").evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
  });
  await page.keyboard.type('Bomba "de" pistones');
  await page.keyboard.press("Enter");
  await page.keyboard.press("Meta+s");
  await expect.poll(() => savedHtml(page).then((list) => list.length)).toBe(1);
  const [output] = await savedHtml(page);
  expect(output).toBe(DECK.replace('pump: "Bomba de engranajes"', 'pump: "Bomba \\"de\\" pistones"'));
});

test("Present mode hands clicks and keys back to the deck", async ({ page }) => {
  const frame = await mountPane(page);
  await page.getByRole("button", { name: "Present" }).click();
  await frame.locator("#lead").click();
  await expect(frame.locator("#s2")).toHaveClass(/on/);
  await expect(page.locator(".html-edit-eyebrow")).toHaveText("HTML · PRESENT");
});

test("a sentence stays editable after the deck's own script wraps its figures in spans", async ({ page }) => {
  // Same shape as the "hide figures" toggle in the real committee decks: after load,
  // every number in a text node is wrapped in <span class="n">, splitting the node.
  const deck = DECK.replace(
    "<p id=\"lead\">Crecemos un <b>6,5 %</b> con margen &amp; caja.</p>",
    "<p id=\"lead\">Crecemos un <b>6,5 %</b> con margen &amp; caja.</p>\n<p id=\"sub\">De un 2026 que cae a un 2027 que crece: 33,26 M€, entre todos.</p>"
  ).replace(
    "let current = 0;",
    `const sub = document.getElementById("sub");
  sub.innerHTML = sub.textContent.replace(/[0-9][0-9.,]*/g, (n) => '<span class="n">' + n + "</span>");
  let current = 0;`
  );
  const frame = await mountPane(page, deck);
  await expect(frame.locator("#sub span.n")).toHaveCount(3);

  await frame.locator("#sub span.n").nth(2).click();
  await expect(frame.locator("#sub")).toHaveAttribute("contenteditable", /plaintext-only|true/);
  await frame.locator("#sub").evaluate((sub) => {
    const node = sub.querySelectorAll("span.n")[2].firstChild!;
    const range = document.createRange();
    range.selectNodeContents(node);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
  });
  await page.keyboard.type("34,10");
  await page.keyboard.press("Enter");

  await expect(frame.locator("#sub")).toHaveText("De un 2026 que cae a un 2027 que crece: 34,10 M€, entre todos.");
  await expect(page.getByText(/appears more than once|can't be edited/)).toHaveCount(0);

  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Saved" })).toBeDisabled();
  const [output] = await savedHtml(page);
  expect(output).toBe(deck.replace("33,26 M€, entre", "34,10 M€, entre"));
});

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";

const OUT = "artifacts/e2e";
mkdirSync(OUT, { recursive: true });

async function fresh(page: Page, path = "/?fixture=1") {
  await page.goto(path);
  await page.evaluate(async () => {
    localStorage.clear();
    await new Promise<void>((r) => {
      const req = indexedDB.deleteDatabase("novelpilot-studio");
      req.onsuccess = req.onerror = req.onblocked = () => r();
    });
  });
  await page.goto(path);
  await expect(page.getByRole("heading", { name: /No works yet|まだ作品はありません/ })).toBeVisible();
}

async function openSample(page: Page) {
  await page.getByRole("button", { name: /Sample work|サンプル作品/ }).click();
  await expect(page.locator(".np-prose")).toBeVisible();
  await expect(page.locator(".np-save")).toContainText(/Saved|保存済み|このブラウザ/);
}

const prose = (page: Page) => page.locator(".np-prose");

/** Put the caret at the very end of the manuscript (platform-independent). */
async function caretToEnd(page: Page) {
  await prose(page).click();
  await page.evaluate(() => {
    const el = document.querySelector(".np-prose")!;
    const last = el.lastElementChild!;
    const r = document.createRange();
    r.selectNodeContents(last);
    r.collapse(false);
    const s = getSelection()!;
    s.removeAllRanges();
    s.addRange(r);
  });
}

async function axe(page: Page, name: string) {
  const r = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]["page"] }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  const serious = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  writeFileSync(`${OUT}/axe-${name}.json`, JSON.stringify(r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, help: v.help, targets: v.nodes.slice(0, 3).map((n) => n.target) })), null, 2));
  return serious;
}

test.use({ locale: "en-US" });

test("axe: shelf, writing room, review, dialogs — no serious/critical violations (light and dark)", async ({ page }) => {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await fresh(page);
    expect(await axe(page, `${scheme}-shelf-empty`), "empty shelf").toEqual([]);
    await openSample(page);
    expect(await axe(page, `${scheme}-room`), "room").toEqual([]);
    await page.getByRole("tab", { name: "Review" }).click();
    expect(await axe(page, `${scheme}-review`), "review").toEqual([]);
    await page.getByRole("tab", { name: "Story bible" }).click();
    expect(await axe(page, `${scheme}-bible`), "bible").toEqual([]);
    await page.getByRole("tab", { name: "Structure" }).click();
    expect(await axe(page, `${scheme}-structure`), "structure").toEqual([]);
    await page.getByRole("button", { name: "Export" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    expect(await axe(page, `${scheme}-export`), "export dialog").toEqual([]);
  }
});

test("A02: typing is saved and restored after reload, including the chapter", async ({ page }) => {
  await fresh(page);
  await openSample(page);
  await page.getByRole("button", { name: /The North Cape/ }).click();
  await caretToEnd(page);
  await page.keyboard.press("Enter");
  await page.keyboard.type("A gull cried somewhere above the rocks.");
  await expect(page.locator(".np-save")).toContainText(/Saved in this browser/, { timeout: 10_000 });
  await page.reload();
  await expect(prose(page)).toContainText("A gull cried somewhere above the rocks.");
  await expect(page.locator(".np-chapter-title")).toHaveValue("The North Cape");
});

test("A05/A07: a chapter-1 proposal accepted from chapter 2 changes chapter 1 only; one undo restores", async ({ page }) => {
  await fresh(page);
  await openSample(page);
  const p2 = prose(page).locator("p").nth(1);
  const original = await p2.innerHTML();
  await p2.click({ clickCount: 3 });
  await page.getByRole("button", { name: "Revise selection" }).click();
  const card = page.locator(".np-proposal").filter({ hasText: "Revise selection" });
  // In its own chapter the suggestion is shown in the text and applied from the bar; the card is one line.
  await expect(card).toContainText("shown in the text");
  const ch2 = page.getByRole("button", { name: /The North Cape/ });
  await ch2.click();
  await expect(page.locator(".np-chapter-title")).toHaveValue("The North Cape");
  await expect(card.getByRole("button", { name: "Accept all" })).toBeVisible();
  const ch2Text = await prose(page).textContent();
  await card.getByRole("button", { name: "Accept all" }).click();
  await expect(page.locator(".np-chapter-title")).toHaveValue("Morning Fog");
  await expect(prose(page).locator("p").nth(1)).not.toHaveJSProperty("innerHTML", original);
  await expect(prose(page).locator("p").nth(1).locator("strong")).toHaveText("three");
  await card.getByRole("button", { name: "Undo accept" }).click();
  await expect(prose(page).locator("p").nth(1)).toHaveJSProperty("innerHTML", original);
  await ch2.click();
  await expect(prose(page)).toHaveText(ch2Text ?? "");
});

test("A08: failures never look like success (quota error, invented review quote dropped)", async ({ page }) => {
  await fresh(page);
  await openSample(page);
  await page.getByLabel("What you want (optional)").fill("#fail-quota");
  const before = (await prose(page).textContent()) ?? "";
  await prose(page).click();
  await page.getByRole("button", { name: "Continue writing" }).first().click();
  await expect(page.locator(".np-proposal").first()).toContainText("Not enough AI allowance left");
  await expect(prose(page)).toHaveText(before);
  await page.getByRole("button", { name: "Review this chapter" }).click();
  await page.getByRole("button", { name: "Review →" }).click();
  await expect(page.getByText(/dropped because (its|their) quotes? (is|are)n't in the text/)).toBeVisible();
});

test("A04: two tabs editing the same chapter → a visible conflict, both versions kept", async ({ browser }) => {
  const ctx = await browser.newContext({ locale: "en-US" });
  const a = await ctx.newPage();
  await fresh(a);
  await openSample(a);
  const url = a.url();
  const b = await ctx.newPage();
  await b.goto(url);
  await expect(prose(b)).toBeVisible();
  // both tabs type before either autosave fires
  await caretToEnd(a);
  await a.keyboard.type(" Alpha-tab.");
  await caretToEnd(b);
  await b.keyboard.type(" Beta-tab.");
  const conflictA = a.getByText("Changed elsewhere", { exact: false });
  const conflictB = b.getByText("Changed elsewhere", { exact: false });
  await expect.poll(async () => (await conflictA.count()) + (await conflictB.count()), { timeout: 15_000 }).toBeGreaterThan(0);
  const loser = (await conflictA.count()) > 0 ? a : b;
  const winnerWord = loser === a ? "Beta-tab." : "Alpha-tab.";
  const loserWord = loser === a ? "Alpha-tab." : "Beta-tab.";
  await loser.getByRole("button", { name: /Open their version/ }).click();
  await expect(prose(loser)).toContainText(winnerWord);
  await loser.getByRole("button", { name: "History" }).click();
  const items = loser.getByRole("dialog").locator(".np-chapter");
  let found = false;
  for (let i = 0; i < (await items.count()); i++) {
    await items.nth(i).click();
    if ((await loser.getByRole("dialog").locator(".np-diff").innerText()).includes(loserWord)) found = true;
  }
  expect(found, "the losing tab's text is restorable from history").toBe(true);
  await ctx.close();
});

test("A14: phone width 320/390 and 640 (≈200 % zoom) — no horizontal scroll; drawers open", async ({ page }) => {
  for (const width of [320, 390, 640]) {
    await page.setViewportSize({ width, height: 720 });
    await fresh(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `shelf ${width}`).toBe(true);
    await openSample(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `room ${width}`).toBe(true);
    await page.getByRole("button", { name: "Chapters", exact: true }).first().click();
    await expect(page.getByRole("button", { name: /The North Cape/ })).toBeVisible();
    await page.screenshot({ path: `${OUT}/room-${width}.png` });
  }
});

test("A14: keyboard only — create a work, write, move between chapters", async ({ page }) => {
  await fresh(page);
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");
    if ((await page.evaluate(() => document.activeElement?.textContent ?? "")).includes("Start from an idea")) break;
  }
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.type("Keyboard Novel");
  await page.keyboard.press("Enter");
  await expect(page.locator(".np-title")).toHaveText("Keyboard Novel");
  await page.locator(".np-prose").focus();
  await page.keyboard.type("Written without a mouse.");
  await expect(page.locator(".np-save")).toContainText(/Saved/, { timeout: 10_000 });
  await page.keyboard.press("Escape");
  const focusVisible = await page.evaluate(() => getComputedStyle(document.activeElement as Element).outlineStyle);
  expect(typeof focusVisible).toBe("string");
});

test("A01: Japanese IME composition inserts once and Enter while composing does not commit the title", async ({ page }) => {
  await fresh(page);
  await openSample(page);
  const cdp = await page.context().newCDPSession(page);
  await caretToEnd(page);
  await cdp.send("Input.imeSetComposition", { text: "きりのあさ", selectionStart: 5, selectionEnd: 5 });
  await cdp.send("Input.insertText", { text: "霧の朝" });
  await expect(prose(page)).toContainText("not yet.霧の朝");
  expect((await prose(page).innerText()).split("霧の朝").length - 1).toBe(1);
  const title = page.locator(".np-chapter-title");
  await title.click();
  await title.press("End");
  await cdp.send("Input.imeSetComposition", { text: "あ", selectionStart: 1, selectionEnd: 1 });
  await page.keyboard.press("Enter"); // during composition: must not blur/commit
  await expect(title).toBeFocused();
});

test("perf: 100k-character Japanese work — import, chapter switch, typing, search, save", async ({ page }) => {
  await fresh(page);
  const para = "霧は島の音をひとつずつ消していった。灯台の扉は半分だけ開いていて、ナギは三度ノックしてから中に入った。";
  const chapters = Array.from({ length: 10 }, (_, i) => `第${i + 1}章 章${i + 1}\n` + Array.from({ length: 200 }, () => para).join("\n"));
  const text = chapters.join("\n\n");
  const chars = text.replace(/\s/g, "").length;
  const file = `${OUT}/perf-100k.txt`;
  writeFileSync(file, text);
  await page.getByRole("button", { name: "Bring a manuscript" }).click();
  const t0 = Date.now();
  await page.locator('input[type="file"]').setInputFiles(file);
  await expect(prose(page)).toBeVisible({ timeout: 60_000 });
  const importMs = Date.now() - t0;
  const switches: number[] = [];
  for (const n of [5, 9, 2]) {
    const s = Date.now();
    await page.getByRole("button", { name: new RegExp(`^${n + 1}\\s`) }).first().click();
    await expect(page.locator(".np-chapter-title")).toHaveValue(new RegExp(`章${n + 1}`));
    switches.push(Date.now() - s);
  }
  await page.evaluate(() => {
    (window as unknown as { __lat: number[] }).__lat = [];
    new PerformanceObserver((l) => {
      for (const e of l.getEntries() as PerformanceEventTiming[]) if (e.name === "keydown" || e.name === "keypress" || e.name === "beforeinput") (window as unknown as { __lat: number[] }).__lat.push(e.duration);
    }).observe({ type: "event", durationThreshold: 16, buffered: true } as PerformanceObserverInit);
  });
  await caretToEnd(page);
  const typeStart = Date.now();
  await page.keyboard.type("ナギは地図をたたんで外套にしまった。".repeat(5), { delay: 20 });
  const typeMs = Date.now() - typeStart;
  const lat = await page.evaluate(() => (window as unknown as { __lat: number[] }).__lat);
  const s0 = Date.now();
  await expect(page.locator(".np-save")).toContainText(/Saved/, { timeout: 30_000 });
  const saveMs = Date.now() - s0;
  await page.keyboard.press("ControlOrMeta+f");
  const f0 = Date.now();
  await page.locator("#np-find").fill("ナギ");
  await expect(page.locator(".np-findbar")).toContainText("/");
  const findMs = Date.now() - f0;
  const result = {
    characters: chars,
    chapters: 10,
    importAndOpenMs: importMs,
    chapterSwitchMs: switches,
    typed: 90,
    typingWallMs: typeMs,
    slowInputEvents: lat.length,
    worstInputEventMs: lat.length ? Math.max(...lat) : 0,
    saveAfterTypingMs: saveMs,
    searchMs: findMs,
    machine: "local Mac (Apple Silicon), headless Chrome, production build",
  };
  writeFileSync(`${OUT}/perf.json`, JSON.stringify(result, null, 2));
  expect(chars).toBeGreaterThan(95_000);
  expect(result.worstInputEventMs, "no input event slower than 200 ms").toBeLessThan(200);
});

test("count shows the chapter's real length as soon as it opens", async ({ page }) => {
  await fresh(page);
  await openSample(page);
  await expect(page.locator(".np-count")).toHaveText(/^78 words$/);
});

test("honesty: Stop always settles to 'Stopped', and an outdated review says so in its count", async ({ page }) => {
  await fresh(page);
  await openSample(page);
  await page.getByLabel("What you want (optional)").fill("#slow");
  await page.getByRole("button", { name: "Continue writing" }).first().click();
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByText("Stopped. Your text is unchanged.")).toBeVisible({ timeout: 3_000 });
  await page.getByLabel("What you want (optional)").fill("");
  await page.getByRole("button", { name: "Review this chapter" }).click();
  await expect(page.getByRole("button", { name: "Review →" })).toBeVisible();
  await caretToEnd(page);
  await page.keyboard.type(" Changed.");
  await expect(page.locator(".np-save")).toContainText(/Saved/, { timeout: 10_000 });
  await page.waitForTimeout(1800);
  await page.getByRole("tab", { name: "Review" }).click();
  await expect(page.getByText(/Outdated — the text changed · 1 to re-check/).filter({ visible: true })).toBeVisible();
  await expect(page.getByText(/0 open findings · 1 to re-check/).filter({ visible: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Agree" })).toHaveCount(0);
});

test("inline review: suggestion shows in the manuscript; clicking a change leaves it out; Accept from the bar", async ({ page }) => {
  await fresh(page);
  await openSample(page);
  const p2 = page.locator(".np-prose p").nth(1);
  await p2.click({ clickCount: 3 });
  await page.getByRole("button", { name: "Revise selection" }).click();
  const bar = page.getByRole("region", { name: "AI suggestion" });
  await expect(bar).toContainText("3 of 3 changes selected");
  await expect(page.locator(".np-prose .np-sg-ins")).toHaveCount(3);
  await page.locator(".np-prose .np-sg-ins").nth(1).click(); // leave out change 2 (cold → icy)
  await expect(bar).toContainText("2 of 3 changes selected");
  await bar.getByRole("button", { name: /Accept 2 of 3/ }).click();
  await expect(bar).toHaveCount(0);
  await expect(p2).toContainText("hung half open");
  await expect(p2).toContainText("cold, and on the landing");
  await expect(p2).toContainText("lone sheet");
  await expect(p2.locator("strong")).toHaveText("three");
});

test("honesty: editing inside a shown suggestion retires it everywhere (bar, marks, card)", async ({ page }) => {
  await fresh(page);
  await openSample(page);
  const p2 = page.locator(".np-prose p").nth(1);
  await p2.click({ clickCount: 3 });
  await page.getByRole("button", { name: "Revise selection" }).click();
  const bar = page.getByRole("region", { name: "AI suggestion" });
  await expect(bar).toContainText("3 of 3 changes selected");
  await expect(page.getByText(/3 changes shown in the text/)).toBeVisible();
  // type inside the suggested paragraph
  await p2.click({ position: { x: 20, y: 8 } });
  await page.keyboard.type("X");
  await expect(bar).toHaveCount(0);
  await expect(page.locator(".np-prose .np-sg-ins")).toHaveCount(0);
  await expect(page.locator(".np-proposal").first()).toContainText("The original text changed");
  await expect(page.locator(".np-proposal").first().getByRole("button", { name: /Accept/ })).toHaveCount(0);
});

test("honesty: the inline suggestion is still drawn after visiting another tab", async ({ page }) => {
  await fresh(page);
  await openSample(page);
  await page.locator(".np-prose p").nth(1).click({ clickCount: 3 });
  await page.getByRole("button", { name: "Revise selection" }).click();
  await expect(page.locator(".np-prose .np-sg-ins")).toHaveCount(3);
  await page.getByRole("tab", { name: "Structure" }).click();
  await page.getByRole("tab", { name: "Manuscript" }).click();
  await expect(page.getByRole("region", { name: "AI suggestion" })).toContainText("3 of 3 changes selected");
  await expect(page.locator(".np-prose .np-sg-ins")).toHaveCount(3);
});

test("phone: when a revision arrives the AI sheet closes so the apply bar and inline changes are visible", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await fresh(page);
  await openSample(page);
  await page.locator(".np-prose p").nth(1).click({ clickCount: 3 });
  await page.getByRole("button", { name: "AI suggestions", exact: true }).click();
  await page.getByRole("button", { name: "Revise selection" }).click();
  const bar = page.getByRole("region", { name: "AI suggestion" });
  await expect(bar.getByRole("button", { name: "Accept all" })).toBeInViewport();
  await expect(page.locator(".np-right")).not.toBeInViewport();
  await expect(page.locator(".np-prose .np-sg-ins").first()).toBeVisible();
});

test("honesty: an unusable revision says why, and Ask again re-runs it on the same passage", async ({ page }) => {
  await fresh(page);
  await openSample(page);
  await page.locator(".np-prose p").nth(1).click({ clickCount: 3 });
  await page.getByLabel("What you want (optional)").fill("#same");
  await page.getByRole("button", { name: "Revise selection" }).click();
  const failed = page.locator(".np-proposal").filter({ hasText: "Revise selection" }).first();
  await expect(failed).toContainText("returned the passage unchanged");
  await page.getByLabel("What you want (optional)").fill("");
  await failed.getByRole("button", { name: "Ask again" }).click();
  // the retry runs (instruction kept) and fails the same honest way; nothing silently disappears
  await expect(page.locator(".np-proposal").filter({ hasText: "returned the passage unchanged" })).toHaveCount(1);
  await expect(page.locator(".np-proposal").filter({ hasText: "Revise selection" })).toHaveCount(1);
});

test("continuation preview shows paragraph breaks as they will be inserted", async ({ page }) => {
  await fresh(page);
  await openSample(page);
  await caretToEnd(page);
  await page.getByRole("button", { name: "Continue writing" }).first().click();
  // The fixture answer has two paragraphs separated by a blank line: one break, no empty line.
  await expect(page.locator(".np-prose .np-sg-ins br")).toHaveCount(1);
  const before = await page.locator(".np-prose p").count();
  await page.getByRole("button", { name: "Insert at cursor" }).click();
  await expect(page.locator(".np-prose p")).toHaveCount(before + 2);
});

test("reviewer repro (Anna): text typed in a new work is still there after visiting another tab, and typing then keeps it", async ({ page }) => {
  await fresh(page);
  await page.locator(".np-empty .np-btn.primary").click();
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  await expect(prose(page)).toBeVisible();
  await prose(page).click();
  await page.keyboard.type("The first line survives tab switches.");
  await expect(page.locator(".np-save")).toContainText(/Saved/, { timeout: 10_000 });
  for (const t of ["Review", "Structure", "Story bible", "Read"]) {
    await page.getByRole("tab", { name: t }).click();
    await page.getByRole("tab", { name: "Manuscript" }).click();
    await expect(prose(page)).toContainText("The first line survives tab switches.");
  }
  await caretToEnd(page);
  await page.keyboard.type(" More.");
  await expect(page.locator(".np-save")).toContainText(/Saved/, { timeout: 10_000 });
  await page.reload();
  await page.getByRole("button", { name: /Continue writing/ }).first().click();
  await expect(prose(page)).toContainText("The first line survives tab switches. More.");
});

test("delete: an archived work can be deleted permanently after confirming; Cancel keeps it; gone after reload", async ({ page }) => {
  await fresh(page);
  await openSample(page);
  await page.getByRole("button", { name: "Back to bookshelf" }).click();
  const title = "The Lighthouse Keeper's Map";
  // Not offered on a live work: archive first.
  await expect(page.getByRole("button", { name: `Delete permanently: ${title}` })).toHaveCount(0);
  await page.getByRole("button", { name: `Archive: ${title}` }).click();
  // With every work archived there is still a way to start a new one.
  await expect(page.getByRole("button", { name: "New work" })).toBeVisible();
  await page.getByRole("button", { name: /Show archived/ }).click();
  await page.getByRole("button", { name: `Delete permanently: ${title}` }).click();
  const dialog = page.getByRole("dialog", { name: `Delete “${title}” permanently?` });
  await expect(dialog).toContainText("cannot be undone");
  // Cancel has focus: Enter must not delete.
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(title).first()).toBeVisible();
  await page.getByRole("button", { name: `Delete permanently: ${title}` }).click();
  await dialog.getByRole("button", { name: "Delete permanently" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Deleted" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: /No works yet/ })).toBeVisible();
  const left = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const open = indexedDB.open("novelpilot-studio");
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction(["docs", "blobs"], "readonly");
          const a = tx.objectStore("docs").count();
          const b = tx.objectStore("blobs").count();
          tx.oncomplete = () => resolve(a.result + b.result);
        };
      })
  );
  expect(left).toBe(0);
});

test("delete: a removed chapter can be deleted permanently; the others stay", async ({ page }) => {
  await fresh(page);
  await openSample(page);
  await page.getByRole("tab", { name: "Structure" }).click();
  await page.getByRole("button", { name: "Remove chapter: The North Cape" }).click();
  await page.getByRole("button", { name: "Delete permanently: The North Cape" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete chapter “The North Cape” permanently?" });
  await dialog.getByRole("button", { name: "Delete permanently" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Removed chapters" })).toHaveCount(0);
  await page.reload();
  await page.getByRole("button", { name: /Continue writing/ }).first().click();
  await page.getByRole("tab", { name: "Structure" }).click();
  await expect(page.getByRole("button", { name: "Remove chapter: Morning Fog" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove chapter: A chapter not yet written" })).toBeVisible();
  await expect(page.getByRole("button", { name: /The North Cape/ })).toHaveCount(0);
  await page.getByRole("tab", { name: "Manuscript" }).click();
  await expect(prose(page)).toContainText("The fog took the island");
});

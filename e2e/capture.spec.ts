// UI quality loop capture: every main state, 1440 and 390 px, light and dark. Run: npx playwright test e2e/capture.spec.ts
import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";

// Without UI_ITER (plain `npm run e2e`) the run is a smoke test and writes to the git-ignored e2e folder.
const ITER = process.env.UI_ITER;
const OUT = ITER ? `artifacts/ui/iter-${ITER}` : "artifacts/e2e/capture";
mkdirSync(OUT, { recursive: true });
test.use({ locale: "en-US" });

async function reset(page: Page) {
  await page.goto("/?fixture=1");
  await page.evaluate(async () => {
    localStorage.clear();
    await new Promise<void>((r) => {
      const q = indexedDB.deleteDatabase("novelpilot-studio");
      q.onsuccess = q.onerror = q.onblocked = () => r();
    });
  });
  await page.goto("/?fixture=1");
}

for (const [w, h] of [[1440, 900], [390, 844]] as const) {
  for (const scheme of ["light", "dark"] as const) {
    test(`capture ${w} ${scheme}`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      const shot = (name: string) => page.screenshot({ path: `${OUT}/${name}-${w}-${scheme}.png` });
      await reset(page);
      await expect(page.getByRole("heading", { name: "No works yet" })).toBeVisible();
      await shot("01-shelf-empty");
      await page.getByRole("button", { name: "Sample work" }).click();
      await expect(page.locator(".np-prose")).toBeVisible();
      await expect(page.locator(".np-save")).toContainText(/Saved/);
      await shot("03-room");
      if (w < 1080) {
        await page.getByRole("button", { name: "AI suggestions" }).click();
      }
      const p2 = page.locator(".np-prose p").nth(1);
      if (w < 1080) await page.keyboard.press("Escape");
      await p2.click({ clickCount: 3 });
      if (w < 1080) await page.getByRole("button", { name: "AI suggestions" }).click();
      await page.getByRole("button", { name: "Revise selection" }).click();
      await expect(page.getByRole("button", { name: "Accept all" }).first()).toBeVisible();
      await shot("04-ai-diff");
      if (w < 1080) {
        await page.keyboard.press("Escape");
        await expect(page.getByRole("region", { name: "AI suggestion" })).toBeVisible();
        await shot("04c-inline");
        await page.getByRole("button", { name: "AI suggestions" }).click();
      } else {
        await page.getByRole("button", { name: "AI suggestions" }).click(); // close the panel: manuscript + bar only
        await shot("04c-inline");
        await page.getByRole("button", { name: "AI suggestions" }).click();
      }
      await page.getByLabel("What you want (optional)").fill("#fail-quota");
      await page.getByRole("button", { name: "Continue writing" }).first().click();
      await expect(page.getByText("Not enough AI allowance left")).toBeVisible();
      await page.getByLabel("What you want (optional)").fill("");
      await shot("05-ai-error");
      await page.getByLabel("What you want (optional)").fill("#slow");
      await page.getByRole("button", { name: "Continue writing" }).first().click();
      await expect(page.getByText("Generating").first()).toBeVisible();
      await page.getByLabel("What you want (optional)").fill("");
      await shot("05b-ai-running");
      await page.getByRole("button", { name: "Stop" }).click();
      await page.getByRole("button", { name: "Review this chapter" }).click();
      await page.getByRole("button", { name: "Review →" }).click();
      await expect(page.getByRole("heading", { name: "Review", level: 1 })).toBeVisible();
      await shot("06-review");
      await page.getByRole("tab", { name: "Manuscript" }).click();
      if (w < 1080) await page.keyboard.press("Escape");
      await page.locator(".np-prose p").first().click();
      await page.keyboard.press("End");
      await page.keyboard.type(" Later edit.");
      await expect(page.locator(".np-save")).toContainText(/Saved/, { timeout: 10_000 });
      await page.waitForTimeout(1800);
      await page.getByRole("tab", { name: "Review" }).click();
      await expect(page.getByText(/Outdated/).filter({ visible: true }).first()).toBeVisible();
      await shot("06b-review-stale");
      await page.getByRole("tab", { name: "Story bible" }).click();
      await shot("07-bible");
      await page.getByRole("tab", { name: "Structure" }).click();
      await shot("08-structure");
      await page.getByRole("tab", { name: "Manuscript" }).click();
      await page.getByRole("button", { name: "History" }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.getByRole("dialog").locator(".np-chapter").first().click();
      await shot("09-history");
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Export" }).click();
      await expect(page.getByRole("dialog")).toContainText("Plain text");
      await shot("10-export");
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Back to bookshelf" }).click();
      await expect(page.getByText("Continue writing").first()).toBeVisible();
      await shot("02-shelf");
      if (w < 1080) {
        await page.getByRole("button", { name: "Continue writing" }).first().click();
        await page.getByRole("button", { name: "Chapters", exact: true }).first().click();
        await shot("11-phone-chapters");
      }
    });
  }
}

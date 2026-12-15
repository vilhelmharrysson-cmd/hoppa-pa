// Tillgänglighet med axe (WCAG 2.2 AA + god praxis) i de viktigaste vyerna, i ljust och mörkt läge.
import AxeBuilder from "@axe-core/playwright";
import { test, expect, openHome, STHLM } from "./fixtures.mjs";

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
async function check(page, name) {
  await page.waitForTimeout(800);
  const r = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const msg = r.violations.map((v) => `${name}: ${v.id} – ${v.help}\n  ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join("\n  ")}`).join("\n");
  expect(r.violations, msg).toEqual([]);
}

for (const scheme of ["light", "dark"]) {
  test.describe(`tillgänglighet, ${scheme === "light" ? "ljust" : "mörkt"} läge`, () => {
    test.use({ colorScheme: scheme, geolocation: STHLM, permissions: ["geolocation"] });

    test("flikarna", async ({ page }) => {
      await openHome(page);
      await check(page, "hem");
      for (const t of ["ride", "walk", "me"]) { await page.click(`[data-tabv=${t}]`); await check(page, t); }
    });
    test("turen", async ({ page }) => {
      await openHome(page);
      await page.click("[data-tabv=ride]");
      await page.locator("button[data-group]").first().click();
      await expect(page.locator("#stopName")).not.toBeEmpty();
      await check(page, "tur");
    });
    test("Utforska och Mer om platsen", async ({ page }) => {
      await page.goto("/#utforska");
      await expect(page.locator("#expName")).not.toBeEmpty({ timeout: 20_000 });
      await check(page, "utforska");
      await page.click("#expModeList"); await check(page, "utforska-lista");
      await page.click("#expModeMap"); await page.click("#expMore");
      await expect(page.locator("#plView")).toBeVisible();
      await check(page, "mer om platsen");
    });
    test("Blindbiljett", async ({ page }) => {
      await openHome(page, "/?debug&bbfrom=59.3326,18.0649");
      await page.click("#bbEntry");
      await expect(page.locator("#bbStart")).toBeEnabled({ timeout: 30_000 });
      await check(page, "blindbiljett");
    });
  });
}

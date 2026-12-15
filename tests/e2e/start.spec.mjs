import { test, expect, openHome } from "./fixtures.mjs";

test("startsidan laddar och flikarna fungerar", async ({ page }) => {
  await openHome(page);
  await expect(page.locator("h1.logo")).toBeAttached();
  for (const [tab, sel] of [["ride", "button[data-group]"], ["walk", "#expCard"], ["me", "#meH"], ["home", "#hlEntry"]]) {
    await page.click(`[data-tabv=${tab}]`);
    await expect(page.locator("body")).toHaveAttribute("data-tab", tab);
    await expect(page.locator(sel).first()).toBeVisible();
  }
});

test("byta stad", async ({ page }) => {
  await openHome(page);
  await page.locator("#cityPick button", { hasText: "Göteborg" }).click();
  await page.click("[data-tabv=ride]");
  await expect(page.locator('button[data-group^="goteborg"]').first()).toBeVisible();
});

test("startsidan hoppar inte när appen startar", async ({ page }) => {
  await page.addInitScript(() => {
    window.__cls = 0;
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; })
      .observe({ type: "layout-shift", buffered: true });
  });
  await openHome(page);
  await page.waitForTimeout(2500);
  expect(await page.evaluate(() => window.__cls)).toBeLessThan(0.1);
});

test("kartbiblioteket laddas inte på startsidan", async ({ page }) => {
  await openHome(page);
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => !!window.maplibregl)).toBe(false);
});

import { test, expect, openHome } from "./fixtures.mjs";

test("öppna en linje, läs berättelsen och gå tillbaka", async ({ page }) => {
  await openHome(page);
  await page.click("[data-tabv=ride]");
  await page.locator("button[data-group]").first().click();
  await expect(page.locator("body")).toHaveAttribute("data-view", "tour");
  await expect(page.locator("#stopName")).not.toBeEmpty();
  await expect(page.locator("#listen")).toBeVisible();
  // kartan laddas när turen öppnas
  await expect.poll(() => page.evaluate(() => !!window.maplibregl), { timeout: 20_000 }).toBe(true);
  await page.click("#backBtn");
  await expect(page.locator("body")).toHaveAttribute("data-view", "home");
});

test("Mer om platsen öppnas från turen", async ({ page }) => {
  await openHome(page);
  await page.click("[data-tabv=walk]");
  await page.click("[data-tabv=ride]");
  await page.locator("button[data-group]").first().click();
  await page.click("#pcMore");
  await expect(page.locator("#plView")).toBeVisible();
});

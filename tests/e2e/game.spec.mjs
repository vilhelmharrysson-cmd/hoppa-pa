import { test, expect, openHome } from "./fixtures.mjs";

test("tidslinjespelet öppnas och visar brickor", async ({ page }) => {
  await openHome(page);
  await page.click("#hlEntry");
  await expect(page.locator("#hlView")).toBeVisible();
  await expect(page.locator("#hlView")).not.toBeEmpty();
});

import { test, expect, STHLM } from "./fixtures.mjs";

test.use({ geolocation: STHLM, permissions: ["geolocation"] });

test("Utforska fritt visar en plats nära dig, som lista och karta", async ({ page }) => {
  await page.goto("/#utforska");
  await expect(page.locator("body")).toHaveAttribute("data-view", "explore");
  await expect(page.locator("#expName")).not.toBeEmpty({ timeout: 20_000 });
  await page.click("#expModeList");
  await page.click("#expModeMap");
  await page.click("#expMore");
  await expect(page.locator("#plView")).toBeVisible();
});

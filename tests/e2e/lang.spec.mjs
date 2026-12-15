import { test, expect, openHome } from "./fixtures.mjs";

test.describe("engelska", () => {
  test.use({ lang: "en", locale: "en-GB" });
  test("menyn och turen är på engelska", async ({ page }) => {
    await openHome(page);
    await expect(page.locator("[data-tabv=home]")).toContainText("Home");
    await expect(page.locator("[data-tabv=ride]")).toContainText("Ride");
    await page.click("[data-tabv=ride]");
    await page.locator("button[data-group]").first().click();
    await expect(page.locator("#listen")).toContainText(/Listen/i);
  });
});

import { test, expect, openHome, STHLM } from "./fixtures.mjs";

test.use({ geolocation: STHLM, permissions: ["geolocation"] });

test("Berätta om en plats öppnas och stängs", async ({ page }) => {
  await openHome(page);
  await page.click("[data-tabv=walk]");
  await page.click("#psCard");
  await expect(page.locator("#psView")).toBeVisible();
  await expect(page.locator("#psForm")).toBeVisible();
  await page.click("#psClose");
  await expect(page.locator("#psView")).toBeHidden();
});

test("Spela in en promenad öppnas och stängs", async ({ page }) => {
  await openHome(page);
  await page.click("[data-tabv=walk]");
  await page.click("#recCard");
  await expect(page.locator("body")).toHaveAttribute("data-view", "rec");
  await expect(page.locator("#recRecord")).toBeVisible();
  await page.click("#recClose");
  await expect(page.locator("body")).toHaveAttribute("data-view", "home");
});

test("modulerna laddas inte vid start men finns strax efter", async ({ page }) => {
  await page.addInitScript(() => document.addEventListener("DOMContentLoaded", () => {
    window.__early = [...document.scripts].filter((s) => /\/js\/(?!main)/.test(s.src)).length;
  }));
  await openHome(page);
  expect(await page.evaluate(() => window.__early), "moduler som laddades redan vid start").toBe(0);
  const loaded = () => page.evaluate(() => [...document.scripts].filter((s) => /\/js\/(?!main)/.test(s.src)).length);
  await expect.poll(loaded, { timeout: 10_000 }).toBe(Object.keys(await page.evaluate(() => window.HP_MODS)).length);
});

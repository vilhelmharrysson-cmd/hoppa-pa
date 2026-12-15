// Gemensam start för alla tester: svenska, vald stad, inga bilder eller väder från nätet,
// och testet fallerar om sidan kastar ett JavaScript-fel.
import { test as base, expect } from "@playwright/test";

export const STHLM = { latitude: 59.3326, longitude: 18.0649 };
export const GBG = { latitude: 57.7072, longitude: 11.9668 };

export const test = base.extend({
  lang: ["sv", { option: true }],
  city: ["Stockholm", { option: true }],
  page: async ({ page, lang, city }, use) => {
    await page.addInitScript(([l, c]) => {
      try { localStorage.setItem("hp_lang", l); localStorage.setItem("hp_city", c); } catch (e) {}
    }, [lang, city]);
    await page.route(/wikimedia\.org|wikipedia\.org|wikidata\.org|tiles\.openfreemap|api\.open-meteo/, (r) =>
      /open-meteo/.test(r.request().url())
        ? r.fulfill({ contentType: "application/json", body: JSON.stringify({ current: { temperature_2m: 3, weather_code: 3, is_day: 1 } }) })
        : r.abort());
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await use(page);
    expect(errors, "JavaScript-fel på sidan").toEqual([]);
  },
});
export { expect };

// Öppnar startsidan och väntar tills appen har startat (flikarna syns)
export async function openHome(page, path = "/") {
  await page.goto(path);
  await expect(page.locator("#tabBar")).toBeVisible();
}

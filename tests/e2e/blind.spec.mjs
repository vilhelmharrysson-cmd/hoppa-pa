import { test, expect, openHome, STHLM } from "./fixtures.mjs";

// Resorna kommer från testserverns påhittade op=trip (tests/serve.mjs): gå – buss 99 – gå.
test.use({ geolocation: STHLM, permissions: ["geolocation"] });

const run = (page) => page.evaluate(() => { const r = window.__bb.BB.run; return r && { phase: r.phase, i: r.i, n: r.legs.length }; });
async function walkLeg(page) {
  await page.evaluate(() => {
    const R = window.__bb.BB.run, l = R.legs[R.i], f = window.__bb.fix;
    if (l.type === "ride") { l.departs = new Date(Date.now() - 60000).toISOString(); f({ lat: l.from.lat, lon: l.from.lon, acc: 8, t: Date.now() }); }
    f({ lat: l.to.lat, lon: l.to.lon, acc: 8, t: Date.now() });
  });
}

test("hela blindbiljetten: biljett, steg, avslöjande, hemväg och sammanfattning", async ({ page }) => {
  await openHome(page, "/?debug&bbfrom=59.3326,18.0649");
  await page.click("#bbEntry");
  await page.click("[data-len=mid]");
  await expect(page.locator("#bbStart")).toBeEnabled({ timeout: 30_000 });
  await page.click("#bbStart");
  await expect(page.locator(".bb-step")).toBeVisible();
  // åkturen: avstigningen syns som namn eller som "hållplatsen efter …"
  let r = await run(page);
  for (let k = 0; r.phase === "out" && k < 8; k++) {
    if (await page.locator("#bbAlight").count()) await expect(page.locator("#bbAlight")).not.toBeEmpty();
    await walkLeg(page); await page.waitForTimeout(300); r = await run(page);
  }
  await expect(page.locator("#bbBody")).toContainText("Du har kommit fram till");
  await page.click("#bbBackBtn");
  await expect.poll(async () => (await run(page)).phase).toBe("back");
  r = await run(page);
  for (let k = 0; r.phase === "back" && k < 8; k++) { await walkLeg(page); await page.waitForTimeout(300); r = await run(page); }
  await expect(page.locator("#bbBody")).toContainText("Snyggt jobbat");
});

test("en bortgiven biljett öppnas från länken", async ({ page }) => {
  await page.goto("/?bb=stockholm&fr=Testare&m=Hej");
  await expect(page.locator("#bbView")).toBeVisible();
  await expect(page.locator("#bbView")).toContainText("Testare");
});

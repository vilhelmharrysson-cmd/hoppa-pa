// Automatiska tester av Hoppa på. Körs i GitHub Actions vid varje push (.github/workflows/test.yml)
// och lokalt med:  cd tests && npm ci && npx playwright install chromium && npx playwright test
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://localhost:8790",
    ...devices["Pixel 7"],
    locale: "sv-SE",
    timezoneId: "Europe/Stockholm",
    serviceWorkers: "block",
    trace: "off",
    screenshot: "only-on-failure",
  },
  webServer: { command: "node serve.mjs 8790", url: "http://localhost:8790/", reuseExistingServer: !process.env.CI },
});

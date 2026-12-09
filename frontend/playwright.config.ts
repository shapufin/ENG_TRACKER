import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  // Service-worker specs need a production build; `npm run test:e2e:pwa` runs them against
  // `vite preview` (playwright.pwa.config.ts). The dev server has no offline app shell.
  // PDF downloads use playwright.pdf.config.ts to start the Chromium renderer.
  testIgnore: ["**/pwa.spec.ts", "**/offline-data.spec.ts", "**/pdf-export.spec.ts"],
  fullyParallel: false,
  // One retry in CI: enough to absorb flakes, halves the worst-case timeout cost.
  retries: process.env.CI ? 1 : 0,
  // CI e2e runs on SQLite (settings_e2e): parallel workers hit "database is locked".
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? "github" : "list",
  globalSetup: "./e2e/global-setup.ts",
  use: {
    baseURL: "http://127.0.0.1:5173",
    trace: "on-first-retry",
    serviceWorkers: "allow",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile-chromium", use: { ...devices["Pixel 5"] } },
  ],
  webServer: [
    {
      command:
        "python ../manage.py runserver 127.0.0.1:8000 --noreload --settings=config.settings_e2e",
      url: "http://127.0.0.1:8000/api/health/live/",
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: "npm run dev -- --host 127.0.0.1",
      url: "http://127.0.0.1:5173",
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
});

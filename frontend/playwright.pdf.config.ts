import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

const python = process.platform === "win32" ? "py -3.14" : "python";
const rendererPort = process.env.PDF_RENDERER_PORT || "3000";

// Prepare the isolated fixture with manage.py prepare_e2e_db --settings=config.settings_e2e
// before starting this suite. The browser renderer is managed by Playwright.
export default defineConfig({
  ...base,
  testMatch: "**/pdf-export.spec.ts",
  testIgnore: [],
  globalSetup: undefined,
  workers: 1,
  webServer: [
    {
      command: `${python} ../manage.py runserver 127.0.0.1:8000 --noreload --settings=config.settings_e2e`,
      url: "http://127.0.0.1:8000/api/health/live/",
      env: {
        PDF_RENDERER_URL: `http://127.0.0.1:${rendererPort}`,
        PDF_RENDER_ORIGIN: "http://127.0.0.1:5173",
      },
      timeout: 120_000,
    },
    {
      command: "npm run dev -- --host 127.0.0.1 --strictPort",
      url: "http://127.0.0.1:5173",
      timeout: 120_000,
    },
    {
      command: "node ../scripts/dev_pdf_renderer.mjs",
      url: `http://127.0.0.1:${rendererPort}/health`,
      env: {
        PDF_RENDERER_PORT: rendererPort,
      },
      timeout: 30_000,
    },
  ],
});

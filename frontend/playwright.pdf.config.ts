import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

const python = process.platform === "win32" ? "py -3.14" : "python";
const rendererPort = process.env.PDF_RENDERER_PORT || "3000";
const frontendPort = process.env.PDF_E2E_FRONTEND_PORT || "5173";
const frontendOrigin = `http://127.0.0.1:${frontendPort}`;

// Prepare the isolated fixture with manage.py prepare_e2e_db --settings=config.settings_e2e
// before starting this suite. Set E2E_SQLITE_PATH for both commands to use a fresh database.
// The browser renderer is managed by Playwright.
export default defineConfig({
  ...base,
  testMatch: "**/pdf-export.spec.ts",
  testIgnore: [],
  globalSetup: undefined,
  workers: 1,
  use: { ...base.use, baseURL: frontendOrigin },
  webServer: [
    {
      command: `${python} ../manage.py runserver 127.0.0.1:8000 --noreload --settings=config.settings_e2e`,
      url: "http://127.0.0.1:8000/api/health/live/",
      env: {
        PDF_RENDERER_URL: `http://127.0.0.1:${rendererPort}`,
        PDF_RENDER_ORIGIN: frontendOrigin,
      },
      timeout: 120_000,
    },
    {
      command: `npm run dev -- --host 127.0.0.1 --port ${frontendPort} --strictPort`,
      url: frontendOrigin,
      env: { VITE_API_URL: "/api" },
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

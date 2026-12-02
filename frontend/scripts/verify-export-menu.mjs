// Verifies TeamExportMenu: "All records (Excel)…" opens TeamExportDialog only
// after the menu closes (workflow-invariants 94d), via mouse and keyboard.
import { chromium } from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const authPath = path.join(root, "..", "..", ".agent", "uig", "auth.json");
const BASE = process.env.BASE_URL || "http://localhost:5173";

const results = [];
const check = (name, ok, extra = "") => {
  results.push({ name, ok, extra });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${extra ? ` — ${extra}` : ""}`);
};

const browser = await chromium.launch();
try {
  const context = await browser.newContext({
    storageState: authPath,
    viewport: { width: 1440, height: 900 },
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => console.log("PAGEERROR", e.message));

  await page.goto(`${BASE}/team`, { waitUntil: "networkidle" });
  // Dismiss MFA prompt if it appears (it aria-hides the whole page).
  for (let i = 0; i < 10; i += 1) {
    if (page.url().includes("/login")) {
      console.log("redirected to login — auth state stale");
      process.exit(2);
    }
    const mfa = page.getByRole("button", { name: /remind me later/i });
    if (await mfa.count()) {
      await mfa.first().click().catch(() => {});
      await page.keyboard.press("Escape");
      await page.waitForTimeout(500);
      continue;
    }
    const exportVisible = await page
      .getByRole("button", { name: /^Export/ })
      .first()
      .isVisible()
      .catch(() => false);
    if (exportVisible) break;
    await page.waitForTimeout(1000);
  }
  await page.waitForTimeout(800);

  const exportBtn = page.getByRole("button", { name: /^Export/ }).first();
  await exportBtn.waitFor({ state: "visible", timeout: 15000 });

  // --- Mouse path ---
  await exportBtn.click();
  const excelItem = page.getByRole("menuitem", { name: /All records \(Excel\)/ });
  await excelItem.waitFor({ state: "visible", timeout: 5000 });
  await excelItem.click();
  // Dialog must open and the menu must be gone.
  const dialog = page.getByRole("dialog");
  await dialog.waitFor({ state: "visible", timeout: 8000 }).catch(() => {});
  check("mouse: Export > All records opens dialog", (await dialog.count()) > 0);
  check("mouse: menu closed after selection", (await page.getByRole("menu").count()) === 0);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);

  // --- Keyboard path ---
  await exportBtn.focus();
  await page.keyboard.press("Enter");
  await excelItem.waitFor({ state: "visible", timeout: 5000 });
  // Arrow through the menu until focus lands on "All records (Excel)…".
  for (let i = 0; i < 6; i += 1) {
    const focused = await page.evaluate(() => document.activeElement?.textContent ?? "");
    if (/All records/.test(focused)) break;
    await page.keyboard.press("ArrowDown");
  }
  const focusedText = await page.evaluate(() => document.activeElement?.textContent ?? "");
  check("keyboard: focus reached All records item", /All records/.test(focusedText), focusedText);
  await page.keyboard.press("Enter");
  await dialog.waitFor({ state: "visible", timeout: 8000 }).catch(() => {});
  check("keyboard: Export > All records opens dialog", (await dialog.count()) > 0);
  check("keyboard: menu closed after selection", (await page.getByRole("menu").count()) === 0);
  await page.keyboard.press("Escape");

  // --- CSV item still works (menu closes, no dialog) ---
  await exportBtn.click();
  const csvItem = page.getByRole("menuitem", { name: /Current filtered view/ });
  await csvItem.waitFor({ state: "visible", timeout: 5000 });
  const downloadPromise = page
    .waitForEvent("download", { timeout: 8000 })
    .catch(() => null);
  await csvItem.click();
  const download = await downloadPromise;
  check("mouse: Current filtered view triggers CSV download", Boolean(download), download?.suggestedFilename() ?? "");
  check("mouse: no dialog after CSV item", (await page.getByRole("dialog").count()) === 0);

  await context.close();
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);

import { test, expect, type Page } from "@playwright/test";
import { E2E_CREDENTIALS, loginAsUser } from "./helpers";

const CHOICES = [
  { item: "Export by Work Date", file: /\.xlsx$/ },
  { item: "Export by Payroll Period", file: /\.xlsx$/ },
  { item: "Export Pending", file: /\.xlsx$/ },
  { item: "Export Leave", file: /\.xlsx$/ },
];

// An export used to leave <body> with pointer-events: none until a reload.
async function exportEveryChoice(page: Page) {
  const trigger = page.getByRole("button", { name: "Export", exact: true });
  for (const { item, file } of CHOICES) {
    await trigger.click({ timeout: 5000 });
    await page.getByRole("menuitem", { name: new RegExp(item) }).click();
    const dialog = page.getByRole("dialog");
    const download = page.waitForEvent("download");
    await dialog.getByRole("button", { name: "Export", exact: true }).click();
    expect((await download).suggestedFilename()).toMatch(file);
    await expect(dialog).toBeHidden();
    await expect(page.locator("body")).not.toHaveCSS("pointer-events", "none");
    await expect(trigger).toBeFocused();
  }
}

test("HR Reports stays usable after each export", async ({ page }) => {
  await loginAsUser(page, E2E_CREDENTIALS.hr);
  await page.goto("/hr/reports");
  await exportEveryChoice(page);
});

test("Team Overview offers the same exports, limited to the team", async ({ page }) => {
  await loginAsUser(page, E2E_CREDENTIALS.albanianTeamLeader);
  await page.goto("/team");
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/reports/export-")) requests.push(request.url());
  });
  await exportEveryChoice(page);
  expect(requests.length).toBeGreaterThanOrEqual(CHOICES.length);
  for (const url of requests) expect(url).toContain("team_only=true");
});

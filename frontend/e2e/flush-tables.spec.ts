// A table inside a card draws no box of its own, and still selects, sorts and filters.
import { expect, test, type Page } from "@playwright/test";
import { loginAsRole } from "./helpers";

/** Border width of the element that frames the first table. */
const tableFrame = (page: Page) =>
  page
    .getByRole("main")
    .locator("table")
    .first()
    .evaluate((table) => {
      const frame = table.parentElement!.parentElement!.parentElement!;
      return getComputedStyle(frame).borderTopWidth;
    });

test("overtime figures filter the flush table", async ({ page }) => {
  await loginAsRole(page, "employeeA");
  await page.goto("/overtime");
  const figures = page.getByRole("region", { name: /summary metrics/i });
  const pending = figures.getByRole("button", { name: /pending review/i });
  await pending.click();
  await expect(pending).toHaveAttribute("aria-pressed", "true");
  const value = pending.locator(".text-kpi");
  expect(await value.evaluate((n) => getComputedStyle(n).fontSize)).toBe("26px");
  expect(await tableFrame(page)).toBe("0px");
  const header = page.getByRole("columnheader", { name: /date/i }).getByRole("button");
  await header.click();
  await expect(page.getByRole("columnheader", { name: /date/i })).toHaveAttribute(
    "aria-sort",
    /ascending|descending/
  );
});

test("a leader selects and approves in the flush queue", async ({ page }) => {
  await loginAsRole(page, "albanianTeamLeader");
  await page.goto("/team/approvals");
  const table = page.getByRole("main").getByRole("table");
  await expect(table).toBeVisible();
  expect(await tableFrame(page)).toBe("0px");
  const rows = table.locator("tbody tr");
  const before = await rows.count();
  await table.getByRole("checkbox", { name: /select all rows/i }).check();
  await expect(
    page
      .getByRole("toolbar")
      .or(page.getByText(/selected/i))
      .first()
  ).toBeVisible();
  await table.getByRole("checkbox", { name: /select all rows/i }).uncheck();
  await rows
    .first()
    .getByRole("button", { name: /^approve/i })
    .click();
  const confirm = page.getByRole("dialog").getByRole("button", { name: /approve|confirm/i });
  if (await confirm.isVisible().catch(() => false)) await confirm.click();
  await expect(rows).toHaveCount(before - 1);
});

test("HR and control room tables select inside their cards", async ({ page }) => {
  for (const [role, path] of [
    ["hr", "/hr/team-leaders"],
    ["controlRoom", "/control-room/access"],
  ] as const) {
    await page.context().clearCookies();
    await loginAsRole(page, role);
    await page.goto(path);
    const table = page.getByRole("main").getByRole("table");
    await expect(table).toBeVisible();
    expect(await tableFrame(page)).toBe("0px");
    const box = table.locator("tbody").getByRole("checkbox").first();
    await box.check();
    await expect(box).toBeChecked();
    await expect(page.getByText(/selected/i).first()).toBeVisible();
    await page.evaluate(() => localStorage.clear());
  }
});

// A table inside a card draws no box of its own, and still selects, sorts and filters.
import { expect, test, type Page } from "@playwright/test";
import { django, loginAsRole } from "./helpers";

// CI seeds no queue for this leader, so the spec brings its own row and takes it away.
const ROWS = "OvertimeLog.objects.filter(description='flush-tables spec')";
const IMPORTS = "from apps.overtime.models import Client, OvertimeLog";

test.beforeAll(() => {
  django(`
${IMPORTS}
from django.contrib.auth.models import User
from core.utils.timezone_local import business_today
${ROWS}.delete()
OvertimeLog.objects.create(user=User.objects.get(username='e2e_employee_c'), client=Client.objects.first(),
    date=business_today(), hours=2, description='flush-tables spec')
`);
});

test.afterAll(() => {
  django(`${IMPORTS}\n${ROWS}.delete()`);
});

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
  const approve = table.getByRole("button", { name: /^approve/i });
  await expect(approve.first()).toBeVisible();
  const before = await approve.count();
  const selectAll = table.getByRole("checkbox", { name: /select all rows/i });
  await selectAll.check();
  await expect(page.getByText(/selected/i).first()).toBeVisible();
  await selectAll.uncheck();
  await approve.first().click();
  const confirm = page.getByRole("dialog").getByRole("button", { name: /approve|confirm/i });
  if (await confirm.isVisible().catch(() => false)) await confirm.click();
  await expect(approve).toHaveCount(before - 1);
});

test("HR selects inside its card", async ({ page }) => {
  await loginAsRole(page, "hr");
  await page.goto("/hr/team-leaders");
  const table = page.getByRole("main").getByRole("table");
  await expect(table).toBeVisible();
  expect(await tableFrame(page)).toBe("0px");
  const box = table.locator("tbody").getByRole("checkbox").first();
  await box.check();
  await expect(box).toBeChecked();
  await expect(page.getByText(/selected/i).first()).toBeVisible();
});

test("the control room access table draws no box of its own", async ({ page }) => {
  await loginAsRole(page, "controlRoom");
  await page.goto("/control-room/access");
  await expect(page.getByRole("main").getByRole("table")).toBeVisible();
  expect(await tableFrame(page)).toBe("0px");
});

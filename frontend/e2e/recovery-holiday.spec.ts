import { expect, test } from "@playwright/test";
import { loginAsRole } from "./helpers";

function uniqueBusinessDate(): string {
  const date = new Date();
  date.setDate(date.getDate() + 1 + Math.floor(Math.random() * 18));
  while (date.getDay() === 0 || date.getDay() === 6) date.setDate(date.getDate() + 1);
  return date.toISOString().slice(0, 10);
}

function displayDate(isoDate: string): string {
  const [year, month, day] = isoDate.split("-");
  return `${day}/${month}/${year}`;
}

test("employee submits a Recovery Holiday without vacation-only controls", async ({
  page,
  isMobile,
}) => {
  await loginAsRole(page, "employeeA");
  await page.getByRole("link", { name: "Request Time Off" }).click();
  await page.getByRole("button", { name: "New Request" }).click();

  const dialog = page.getByRole("dialog", { name: "New Request" });
  await dialog.getByRole("button", { name: "Recovery Holiday" }).click();
  await expect(dialog.getByText("Recovery Holiday request")).toBeVisible();
  await expect(dialog.getByText("Allowance remaining")).toHaveCount(0);
  await expect(dialog.getByText("Duration")).toHaveCount(0);

  const date = uniqueBusinessDate();
  const dates = dialog.locator('input[placeholder="DD/MM/YYYY"]');
  await dates.nth(0).fill(displayDate(date));
  await dates.nth(1).fill(displayDate(date));
  await dialog.locator("textarea").fill("Browser check: Recovery Holiday");
  await dialog.getByRole("button", { name: "Save" }).click();

  await expect(dialog).toBeHidden();
  // A table row on desktop, a tappable card on a phone.
  const row = page
    .getByRole(isMobile ? "button" : "row")
    .filter({ hasText: "Recovery Holiday" })
    .filter({ hasText: displayDate(date) });
  await expect(row).toContainText("Recovery Holiday");

  const requestMonth = date.slice(0, 7);
  // On a phone the sidebar is a closed drawer.
  if (isMobile) await page.getByRole("button", { name: "Open menu" }).click();
  await page.locator('a[href="/calendar"]').first().click();
  await expect(page.locator('header[aria-label="Calendar controls"]')).toBeVisible();
  if (requestMonth !== new Date().toISOString().slice(0, 7)) {
    await page.getByRole("button", { name: "Next month" }).click();
  }

  // A phone opens the calendar as a list; the day grid and its filter chips below are desktop-only.
  if (isMobile) {
    await expect(
      page.getByRole("main").getByText("Browser check: Recovery Holiday").first()
    ).toBeVisible();
    return;
  }

  const dateLabel = new Date(`${date}T12:00:00`).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
  const eventCell = page.getByRole("gridcell", { name: dateLabel });
  const event = eventCell.getByRole("button", { name: /Recovery Holiday \(1d\)/ });
  await expect(event).toBeVisible();
  await expect(event).toHaveClass(/bg-tone-accent-surface/);

  await page.getByRole("button", { name: "Filters" }).click();
  const recoveryFilter = page.getByRole("button", { name: "Recovery", exact: true });
  await expect(recoveryFilter).toHaveAttribute("aria-pressed", "true");
  await recoveryFilter.click();
  await expect(event).toHaveCount(0);
  await recoveryFilter.click();
  await expect(event).toBeVisible();
});

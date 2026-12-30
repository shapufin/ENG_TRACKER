// Theme contract for controls, measured in a real browser: one edge, one radius,
// 12px text, equal toolbar heights, and 40px or more on touch.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { loginAsRole } from "./helpers";

const style = (el: Locator) =>
  el.evaluate((node) => {
    const s = getComputedStyle(node);
    return {
      height: Math.round(node.getBoundingClientRect().height),
      font: s.fontSize,
      radius: s.borderTopLeftRadius,
      border: s.borderTopWidth,
      background: s.backgroundColor,
    };
  });

const viewSwitch = (page: Page) => page.getByRole("group", { name: "Entry view mode" });

test("overtime toolbar controls share height, radius and 12px text", async ({ page }) => {
  await loginAsRole(page, "employeeA");
  await page.goto("/overtime");
  await expect(viewSwitch(page)).toBeVisible();

  const header = await style(page.getByRole("searchbox", { name: "Search pages" }));
  const search = await style(page.getByRole("searchbox", { name: /search client/i }));
  const select = await style(page.getByRole("combobox", { name: /filter by status/i }));
  for (const field of [header, search, select]) {
    expect(field).toMatchObject({ height: 36, font: "12px", radius: "8px", border: "1px" });
    expect(field.background).toBe("rgb(255, 255, 255)");
  }
  expect((await style(viewSwitch(page))).height).toBe(36);

  const all = viewSwitch(page).getByRole("button", { name: /all entries/i });
  await all.click();
  await expect(all).toHaveAttribute("aria-pressed", "true");
  await all.press("ArrowLeft");
  const grouped = viewSwitch(page).getByRole("button", { name: /grouped by day/i });
  await expect(grouped).toBeFocused();
  await grouped.press("Enter");
  await expect(grouped).toHaveAttribute("aria-pressed", "true");
});

test("top-bar search finds a page and Enter opens it", async ({ page }) => {
  await loginAsRole(page, "employeeA");
  const search = page.getByRole("searchbox", { name: "Search pages" });
  await search.fill("Overtime");
  await expect(page.getByRole("button", { name: "Overtime" }).last()).toBeVisible();
  await search.press("Escape");
  await expect(search).toHaveValue("");
  await search.fill("Overtime");
  await search.press("Enter");
  await page.waitForURL((url) => url.pathname === "/overtime");
});

test("switches keep working where they replaced hand-written ones", async ({ page }) => {
  const press = async (group: string, name: string | RegExp) => {
    const button = page.getByRole("group", { name: group }).getByRole("button", { name });
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
  };

  test.setTimeout(90_000);
  await loginAsRole(page, "employeeA");
  await page.goto("/dashboard");
  await press("Week period", "Last Week");
  await page.context().clearCookies();
  await page.evaluate(() => localStorage.clear());
  await loginAsRole(page, "teamLeader");
  await page.goto("/team");
  await press("Row grouping", /day/i);
  await page.goto("/calendar");
  await press("Calendar view", "Week");
  await page.goto("/ticket-kpi/dashboard");
  await press("Performance period", "Yearly");
  await page.goto("/skills/team");
  await press("Skills view", /heatmap/i);
});

test.describe("touch", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("fields and segments stay 40px or more", async ({ page }) => {
    await loginAsRole(page, "employeeA");
    await page.goto("/overtime");
    await expect(viewSwitch(page)).toBeVisible();
    for (const control of [
      page.getByRole("searchbox", { name: /search client/i }),
      page.getByRole("combobox", { name: /filter by status/i }),
      viewSwitch(page).getByRole("button").first(),
    ]) {
      expect((await style(control)).height).toBeGreaterThanOrEqual(40);
    }
  });
});

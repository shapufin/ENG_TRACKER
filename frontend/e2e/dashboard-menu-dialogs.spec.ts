import { test, expect } from "@playwright/test";
import { E2E_CREDENTIALS, loginAsUser } from "./helpers";

// A dialog opened from a menu can leave <body> unclickable (workflow-invariants 94d).
test("dashboard menu dialogs leave the page usable", async ({ page }) => {
  await loginAsUser(page, E2E_CREDENTIALS.admin);
  await page.goto("/admin");
  const trigger = page.getByRole("button", { name: "Dashboard actions" });
  const dialog = page.getByRole("dialog").or(page.getByRole("alertdialog"));
  const items = page.getByRole("menuitem");
  const choices = [
    items.filter({ hasText: "Customize dashboard" }),
    items.filter({ hasText: "Reset to default" }),
    items.nth(1), // the first preset, whatever it is called
  ];
  for (const choice of choices) {
    await trigger.click({ timeout: 5000 });
    await choice.click();
    await expect(dialog).toBeVisible();
    // An Escape pressed in the first instant of opening is ignored, so press until it closes.
    await expect(async () => {
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden({ timeout: 1000 });
    }).toPass({ timeout: 10_000 });
    await expect(page.locator("body")).not.toHaveCSS("pointer-events", "none");
  }
  await trigger.click({ timeout: 5000 });
  await expect(items.first()).toBeVisible();
});

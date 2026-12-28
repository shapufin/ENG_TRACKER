/**
 * Squad Meeting follow-ups, clicked against the real stack: removing the squad
 * schedule with an HBPR assigned, the Records member filter and the PM availability page.
 */
import { expect, test, type APIRequestContext } from "@playwright/test";
import { E2E_CREDENTIALS, fetchApiToken, loginAsUser } from "./helpers";

const API = "http://127.0.0.1:8000/api/plugins/tl_scorecard";
const LM = E2E_CREDENTIALS.albanianTeamLeader;
const PM = { username: "e2e_pm", password: LM.password };
const today = () => new Date().toISOString().slice(0, 10);

async function post(request: APIRequestContext, token: string, path: string, data: object) {
  const response = await request.post(`${API}/${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    data,
  });
  expect(response.ok(), `${path}: ${await response.text()}`).toBeTruthy();
  return response.json();
}

test.describe("Squad Meeting follow-ups", () => {
  test.describe.configure({ timeout: 120_000 });

  test("a Line Manager with an HBPR removes the squad schedule", async ({ page, request }) => {
    const token = await fetchApiToken(LM);
    await post(request, token, "meeting-plans/", {
      meeting_type: "team_meeting",
      cadence: "weekly",
      cadence_day_of_week: 0,
    });

    await loginAsUser(page, LM);
    const openSquadTab = async () => {
      await page.goto("/tl-scorecard");
      await page.getByRole("tab", { name: "Squad Meeting" }).click();
    };
    await openSquadTab();
    await page.getByRole("button", { name: "Remove schedule" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();

    await expect(page.getByText("Schedule removed")).toBeVisible();
    await expect(page.getByRole("button", { name: "Remove schedule" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Set schedule" }).first()).toBeVisible();
    await openSquadTab();
    await expect(page.getByRole("button", { name: "Set schedule" }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Remove schedule" })).toHaveCount(0);
  });

  test("the member filter on Records shows one person and can be removed", async ({
    page,
    request,
  }) => {
    const token = await fetchApiToken(LM);
    const overview = await request.get(`${API}/team-members/`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(overview.ok()).toBeTruthy();
    const body = await overview.json();
    const member = (body.results ?? body.members ?? body)[0];
    await post(request, token, "idle-flags/", {
      employee: member.id,
      flagged_on: today(),
      productivity_task: "Followup filter task",
    });

    await loginAsUser(page, LM);
    await page.goto(`/tl-scorecard?tab=records&member=${member.id}`);
    const chip = page.getByRole("button", { name: /^Remove member filter:/ });
    await expect(chip).toContainText(member.full_name);
    await chip.click();
    await expect(chip).toHaveCount(0);
    expect(page.url()).not.toContain("member=");

    await page.goto("/tl-scorecard?tab=records&member=999999");
    await expect(page.getByRole("button", { name: "Remove member filter: unknown" })).toBeVisible();
    await expect(page.getByText("Followup filter task")).toHaveCount(0);
  });

  test("a PM's team availability loads with team sizes and searches", async ({ page }) => {
    await loginAsUser(page, PM);
    await page.goto("/pm/team-availability");
    const search = page
      .getByRole("searchbox")
      .or(page.getByPlaceholder(/search/i))
      .first();
    await expect(search).toBeVisible();
    await expect(page.getByText("team size loading…")).toHaveCount(0);
    await search.fill("nobody-of-this-name");
    await expect(search).toHaveValue("nobody-of-this-name");
    await search.fill("");
    await expect(page.getByText(/could not load/i)).toHaveCount(0);
  });
});

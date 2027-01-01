/**
 * Squad Meeting follow-ups, clicked against the real stack: removing the squad
 * schedule with an HBPR assigned, the Records member filter and the PM availability page.
 */
import { readFile } from "node:fs/promises";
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

  /** An approved and a pending leave of this month for the paired team; kept when they are there. */
  const seedLeave = async (request: APIRequestContext) => {
    const root = "http://127.0.0.1:8000/api";
    const as = async (user: { username: string; password: string }) => ({
      Authorization: `Bearer ${await fetchApiToken(user)}`,
    });
    const month = today().slice(0, 8);
    const known = async () => {
      const answer = await request.get(
        `${root}/users/pm-workspace/leave/?from=${month}01&to=${month}28`,
        { headers: await as(PM) }
      );
      const { results } = (await answer.json()) as { results: { status: string }[] };
      return new Set(results.map(({ status }) => status));
    };
    const employee = await as(E2E_CREDENTIALS.employeeC);
    for (let day = 1; day <= 28; day += 1) {
      const have = await known();
      if (have.has("approved") && have.has("pending")) return;
      const date = `${month}${String(day).padStart(2, "0")}`;
      const made = await request.post(`${root}/leave-management/requests/`, {
        headers: employee,
        data: { request_type: "sick", start_date: date, end_date: date, reason: "e2e" },
      });
      // A weekend, a holiday or a day already taken is refused: the next day is tried.
      if (!made.ok() || have.has("approved")) continue;
      const { id } = (await made.json()) as { id: number };
      const approved = await request.post(`${root}/leave-management/requests/${id}/approve/`, {
        headers: await as(LM),
      });
      expect(approved.ok(), await approved.text()).toBeTruthy();
    }
    throw new Error("No free day for the leave of this test");
  };

  for (const width of [1440, 390]) {
    test(`a PM filters and exports team summaries at ${width} px`, async ({ page, request }) => {
      await seedLeave(request);
      await page.setViewportSize({ width, height: 900 });
      await loginAsUser(page, PM);
      await page.goto("/pm/team-availability");
      await page.getByRole("button", { name: "This month" }).click();
      const count = page.getByText(/^\d+ requests? · \d+ (person|people)$/);
      await expect(count).toBeVisible();
      const total = await count.innerText();
      const rows =
        width < 768
          ? page.getByRole("region", { name: "Recorded leave" }).locator("article")
          : page.getByRole("table", { name: "Recorded leave" }).locator("tbody tr");
      await expect(rows.first()).toBeVisible();
      const teamCount = await rows.count();
      await expect(
        page.getByRole("button", { name: "Export CSV (" + teamCount + ")" })
      ).toBeEnabled();
      await expect(rows.getByRole("button")).toHaveCount(0);
      await expect(rows.getByRole("link")).toHaveCount(0);
      const search = page.getByRole("searchbox", { name: "Search team availability" });
      await search.fill("nobody-of-this-name");
      await expect(page.getByText("No leave matches your filters.")).toBeVisible();
      await expect(page.getByRole("button", { name: /^Export CSV/ })).toBeDisabled();
      await search.fill("");
      await expect(count).toHaveText(total);

      await page.getByRole("button", { name: "Filters" }).click();
      await page.getByRole("combobox", { name: "Status" }).click();
      await page.getByRole("option", { name: "Approved" }).click();
      await expect(rows.first()).toBeVisible();
      if (width < 768)
        await expect(rows.filter({ hasText: /Pending requests: [1-9]/ })).toHaveCount(0);
      else await expect(rows.locator("td:last-child").filter({ hasText: /[1-9]/ })).toHaveCount(0);

      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("button", { name: /^Export CSV \([1-9]\d*\)$/ }).click(),
      ]);
      expect(download.suggestedFilename()).toMatch(/^team-availability-.*\.csv$/);
      const csv = (await readFile(await download.path(), "utf8")).trim().split(/\r?\n/);
      expect(csv[0]).toBe("Team,People with leave,Approved requests,Pending requests,Date range");
      expect(csv.length).toBe(1 + (await rows.count()));
      for (const line of csv.slice(1))
        expect(line).toMatch(/,[1-9]\d*,[1-9]\d*,0,\d{4}-\d{2}-\d{2} to \d{4}-\d{2}-\d{2}$/);
      await page.getByRole("button", { name: "Reset" }).click();
      await expect(page.getByRole("button", { name: "Reset" })).toHaveCount(0);

      await page.getByRole("button", { name: "This month" }).click();
      await expect(count).toHaveText(total);
      await expect(rows).toHaveCount(teamCount);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth
        )
      ).toBeLessThanOrEqual(0);
    });
  }
});

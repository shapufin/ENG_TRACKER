import { execFileSync } from "node:child_process";
import { expect, test, type Download } from "@playwright/test";
import { E2E_CREDENTIALS, fetchApiToken, loginAsRole } from "./helpers";
import { currentBusinessYear } from "../src/lib/date-format-utils";

const API = "http://127.0.0.1:8000/api";
const LONG_GOAL =
  "Document the support rotation and update the handover checklist so that every handover includes a named owner.";

const INSPECT_PDF = `
import json, sys
from pypdf import PdfReader
reader = PdfReader(sys.argv[1])
fonts = sorted({
    str(f.get('/BaseFont') or (f['/FontDescriptor'].get('/FontFamily', '') if '/FontDescriptor' in f else ''))
    for page in reader.pages
    if '/Font' in page['/Resources']
    for font in page['/Resources']['/Font'].values()
    for f in [font.get_object()]
})
print(json.dumps({
    'pages': len(reader.pages),
    'text': ' '.join((page.extract_text() or '') for page in reader.pages),
    'fonts': fonts,
}))
`;

async function checkPdf(
  download: Download,
  filename: RegExp,
  expected: string[],
  maxPages: number,
  path: string
) {
  expect(download.suggestedFilename()).toMatch(filename);
  await download.saveAs(path);
  const args = process.platform === "win32" ? ["-3.14"] : [];
  const python = process.platform === "win32" ? "py" : "python";
  const report = JSON.parse(
    execFileSync(python, [...args, "-c", INSPECT_PDF, path], { encoding: "utf8" })
  ) as {
    pages: number;
    text: string;
    fonts: string[];
  };
  expect(report.pages).toBeGreaterThan(0);
  expect(report.pages).toBeLessThanOrEqual(maxPages);
  const text = report.text.replace(/\s+/g, " ").replaceAll("−", "-");
  for (const marker of expected) expect(text).toContain(marker);
  expect(report.fonts.some((font) => /Plus\s*Jakarta\s*Sans/i.test(font))).toBe(true);
  expect(report.fonts.some((font) => /JetBrainsMono/i.test(font))).toBe(true);
}

test.describe("Ticketed plugin PDFs", () => {
  test.setTimeout(180_000);

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("theme", "dark"));
  });

  test("downloads Engagement month, condensed year and visualization PDFs", async ({
    page,
  }, info) => {
    await loginAsRole(page, "teamLeader");
    await page.goto("/engagement/metrics");
    for (const [menu, filename, label, name] of [
      [
        "this month",
        /^engagement_month_.+_\d{4}-\d{2}\.pdf$/,
        "Request breakdown",
        "engagement-month.pdf",
      ],
      [
        "full year",
        /^engagement_year_.+_\d{4}\.pdf$/,
        "Full-year request breakdown",
        "engagement-year.pdf",
      ],
    ] as const) {
      await page.getByRole("button", { name: "Export Report" }).click();
      const download = page.waitForEvent("download");
      await page.getByRole("menuitem", { name: `PDF report — ${menu}` }).click();
      await checkPdf(
        await download,
        filename,
        ["TL Engagement Report", "Engagement Score", label],
        3,
        info.outputPath(name)
      );
    }
    await page.goto("/engagement/visualize");
    const visual = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export PDF" }).click();
    await checkPdf(
      await visual,
      /^engagement_visual_\d{4}-\d{2}-\d{2}\.pdf$/,
      ["TL Engagement Visual Report", "Approval aging", "Team comparison"],
      5,
      info.outputPath("engagement-visual.pdf")
    );
  });

  test("downloads Scorecard report, visualization and assignment evidence PDFs", async ({
    page,
    request,
  }, info) => {
    const token = await fetchApiToken(E2E_CREDENTIALS.albanianTeamLeader);
    const headers = { Authorization: `Bearer ${token}` };
    const roster = await request.get(`${API}/users/users/my_team_members/?exclude_leaders=true`, {
      headers,
    });
    expect(roster.ok()).toBe(true);
    const members = (await roster.json()) as { user: { id: number; username: string } }[];
    const employee = members.find(({ user }) => user.username === "e2e_employee_c");
    expect(employee).toBeDefined();
    const year = currentBusinessYear();
    const cycle = await request.post(`${API}/plugins/tl_scorecard/epr-cycles/`, {
      headers,
      data: { user: employee!.user.id, year },
    });
    type Cycle = {
      id: number;
      user: number;
      year: number;
      goal_setting_completed_at: string | null;
    };
    let record: Cycle;
    if (cycle.status() === 201) {
      record = (await cycle.json()) as Cycle;
    } else {
      const cycles = await request.get(`${API}/plugins/tl_scorecard/epr-cycles/`, { headers });
      expect(cycles.ok()).toBe(true);
      const data = (await cycles.json()) as Cycle[] | { results: Cycle[] };
      const existing = (Array.isArray(data) ? data : data.results).find(
        (row) => row.user === employee!.user.id && row.year === year
      );
      expect(
        existing,
        "an existing cycle must explain the duplicate create response"
      ).toBeDefined();
      record = existing!;
    }
    if (!record.goal_setting_completed_at) {
      const completed = await request.post(
        `${API}/plugins/tl_scorecard/epr-cycles/${record.id}/complete_stage/`,
        {
          headers,
          data: {
            stage: "goal_setting",
            summary: "Reviewed the annual goals.",
            goal_titles: [
              LONG_GOAL,
              "Review records",
              "Log follow-ups",
              "Update ownership",
              "Share the schedule",
            ],
          },
        }
      );
      expect(completed.ok()).toBe(true);
    }
    const absence = await request.post(`${API}/plugins/tl_scorecard/absences/`, {
      headers,
      data: {
        employee: employee!.user.id,
        absence_date: new Date(Date.now() - 14 * 86_400_000).toISOString().slice(0, 10),
        reason: "PDF export test fixture",
      },
    });
    expect(absence.status()).toBe(201);

    await loginAsRole(page, "albanianTeamLeader");
    await page.goto("/tl-scorecard");
    await page.getByRole("button", { name: "Export Summary", exact: true }).click();
    const report = page.waitForEvent("download");
    await page.getByRole("menuitem", { name: "PDF report — this month" }).click();
    await checkPdf(
      await report,
      /^tl_scorecard_e2e_tl_b_\d{4}-\d{2}\.pdf$/,
      [
        "TL Scorecard Report",
        "KPI summary",
        "Governance records",
        "EPR cycles",
        "Goals",
        "Document the support rotation",
        "every handover includes a named owner",
      ],
      7,
      info.outputPath("scorecard.pdf")
    );

    await page.goto("/tl-scorecard/visualize");
    const visual = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export PDF" }).click();
    await checkPdf(
      await visual,
      /^tl-scorecard-visual\.pdf$/,
      ["TL Scorecard Visual Report", "Review deliveries vs target", "Absences past 5-day SLA"],
      6,
      info.outputPath("scorecard-visual.pdf")
    );

    await page.goto("/tl-scorecard?tab=evidence");
    await page.getByRole("button", { name: "Year-end summary" }).click();
    const evidence = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download PDF" }).click();
    await checkPdf(
      await evidence,
      /^tl-scorecard-evidence-\d+-\d{4}\.pdf$/,
      ["Year-end Evidence Pack", "Cadence meetings held", "Employee EPR meetings"],
      4,
      info.outputPath("evidence.pdf")
    );
  });
});

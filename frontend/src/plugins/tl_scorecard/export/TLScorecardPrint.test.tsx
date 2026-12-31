import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import EvidencePackPrint from "./EvidencePackPrint";
import TLScorecardReportPrint from "./TLScorecardReportPrint";
import TLScorecardVisualPrint from "./TLScorecardVisualPrint";

const metadata = {
  subject: "Sample Line Manager",
  period: "June 2026",
  generated_at: "2026-06-10T10:00:00Z",
  viewer: "Sample Reviewer",
};
const scorecard = {
  month: "2026-06-01",
  team_size: 2,
  review_deliveries_ytd: 4,
  escalation_count: 0,
  meetings: {
    team_meetings_held: 2,
    team_meetings_with_hrbp: 1,
    tl_sync_count: 1,
    one_on_one_compliance_pct: null,
    team_meeting_notes_within_24h: 1,
    onboarding_pct: null,
  },
  pip: { active_count: 0, pending_approval_count: 0 },
  idle: { open_count: 0 },
  absences: { open_count: 0, breached_5_day_sla: 0 },
  seniority: { junior: 1, mid: 1, senior: 0, unset: 0 },
};
const stage = { due_date: "2026-06-30", completed_on_time: 1, team_size: 2, pct_on_time: 50 };
const data = {
  ...metadata,
  scorecard,
  trend: [scorecard],
  review_targets: [6],
  epr: { stages: { goal_setting: stage, mid_year: stage, final_review: stage } },
};

it("places EPR goals in a prose column and leaves masked 1-on-1 data off the charts", () => {
  const longGoal = "Complete the cross-team review and document the approved maintenance process.";
  render(
    <TLScorecardReportPrint
      payload={{
        ...data,
        kpis: [],
        governance: {
          epr_cycles: [
            {
              employee: "Example",
              goal_titles: [longGoal],
              mid_year_on: "2026-06-12",
              hbpr_mid_year: true,
            },
          ],
          epr_stage_evidence: [],
          open_pips: [],
          open_absences: [],
          pending_promotions: [],
        },
        hbpr_evidence: [],
      }}
    />
  );
  expect(screen.getByRole("heading", { name: "TL Scorecard Report" })).toBeVisible();
  const cycles = screen.getByRole("table", { name: "EPR cycles" });
  expect(within(cycles).getByRole("columnheader", { name: "Goals" })).toHaveClass("text-left");
  expect(within(cycles).getByRole("cell", { name: longGoal })).not.toHaveClass("text-right");
  expect(within(cycles).getByText("2026-06-12 (HBPR)")).toBeVisible();
  expect(screen.queryByRole("heading", { name: "1-on-1 compliance" })).not.toBeInTheDocument();
});

it("marks review pace and renders horizontal risk labels", () => {
  const risky = { ...scorecard, absences: { open_count: 1, breached_5_day_sla: 1 } };
  render(<TLScorecardVisualPrint payload={{ ...data, scorecard: risky }} />);
  expect(screen.getByRole("heading", { name: "TL Scorecard Visual Report" })).toBeVisible();
  expect(screen.getByText("-2 vs pro-rata target at the end of the trend")).toBeVisible();
  expect(screen.getByText("Absences past 5-day SLA")).toBeVisible();
});

it("gives the KPI metric column most of the width and flows governance without a forced break", () => {
  const { container } = render(
    <TLScorecardReportPrint
      payload={{
        ...data,
        kpis: [
          {
            area: "Meetings",
            metric: "Team meeting notes within 24 hours",
            kind: "pct",
            value: 50,
            target: 90,
            status: "off",
          },
        ],
        governance: {
          epr_cycles: [],
          epr_stage_evidence: [],
          open_pips: [],
          open_absences: [],
          pending_promotions: [],
        },
        hbpr_evidence: [],
      }}
    />
  );
  const kpi = screen.getByRole("table", { name: "KPI summary" });
  const widths = Array.from(kpi.querySelectorAll("col")).map((col) => col.style.width);
  expect(widths[1]).toBe("46%");
  expect(container.querySelector("section.print-section")).toBeNull();
  expect(screen.getByRole("heading", { name: "Governance records" })).toBeVisible();
});

it("prints compact notes instead of empty risk and seniority charts", () => {
  const empty = { ...scorecard, seniority: { junior: 0, mid: 0, senior: 0, unset: 0 } };
  render(<TLScorecardVisualPrint payload={{ ...data, scorecard: empty }} />);
  expect(screen.getByText("No active risks recorded.")).toBeVisible();
  expect(screen.getByText("No seniority levels recorded.")).toBeVisible();
  expect(screen.queryByText("Absences past 5-day SLA")).not.toBeInTheDocument();
});

it("prints the seniority note when the payload carries a null seniority block", () => {
  // Deprecated/nullable after the API cutover: no dereference, same note.
  render(
    <TLScorecardVisualPrint payload={{ ...data, scorecard: { ...scorecard, seniority: null } }} />
  );
  expect(screen.getByText("No seniority levels recorded.")).toBeVisible();
});

it("includes held and expected counts and employee attendance in the evidence pack", () => {
  render(
    <EvidencePackPrint
      payload={{
        ...metadata,
        pack: {
          assignment: {
            hbpr_name: "Sample Partner",
            cadence: "weekly",
            effective_from: "2026-01-01",
          },
          cadence_held: 8,
          cadence_expected: 10,
          coverage_pct: 80,
          meetings: [],
          employee_epr: [
            {
              user_id: 1,
              user_name: "Example",
              mid_year: { completed_on: "2026-06-01", hbpr_present: true },
              final_review: null,
            },
          ],
        },
      }}
    />
  );
  expect(screen.getByRole("heading", { name: "Year-end Evidence Pack" })).toBeVisible();
  expect(screen.getByText("80%")).toBeVisible();
  const table = screen.getByRole("table", { name: "Employee EPR meetings" });
  expect(within(table).getByText(/HBPR present/)).toBeVisible();
  expect(within(table).getByText("Not held")).toBeVisible();
});

const packRow = {
  action_items: "",
  reference_url: "",
  recorded_by_name: "Sample Line Manager",
  cancel_reason: "",
};

it("names the squad meeting and its sources in the evidence pack", () => {
  render(
    <EvidencePackPrint
      payload={{
        ...metadata,
        pack: {
          assignment: { hbpr_name: "Sample Partner", cadence: "weekly" },
          cadence_held: 2,
          cadence_expected: 4,
          coverage_pct: 50,
          meetings: [
            {
              ...packRow,
              id: 1,
              source: "earlier",
              occurred_on: "2026-05-04",
              shared_summary: "a",
            },
            {
              ...packRow,
              id: 1,
              source: "meeting",
              occurred_on: "2026-06-01",
              shared_summary: "b",
            },
          ],
          cancelled_meetings: [
            {
              ...packRow,
              id: 1,
              source: "skipped",
              occurred_on: "2026-06-08",
              shared_summary: "",
            },
          ],
          employee_epr: [],
        },
      }}
    />
  );
  const table = screen.getByRole("table", { name: "Squad Meetings and EPR participation" });
  expect(within(table).getByText("Squad Meeting (earlier entry)")).toBeVisible();
  expect(within(table).getByText("Squad Meeting")).toBeVisible();
  expect(within(table).getByText("Skipped Squad Meeting")).toBeVisible();
  expect(screen.getByText("Squad Meetings held")).toBeVisible();
});

it("titles the report's partnership section as squad meetings and shows skipped slots", () => {
  render(
    <TLScorecardReportPrint
      payload={{
        ...data,
        kpis: [],
        governance: {
          epr_cycles: [],
          epr_stage_evidence: [],
          open_pips: [],
          open_absences: [],
          pending_promotions: [],
        },
        hbpr_evidence: [
          {
            kind_display: "Squad Meeting",
            occurred_on: "2026-06-08",
            status: "skipped",
            cancel_reason: "",
            recorded_by: "Sample Line Manager",
            shared_summary: "",
            action_items: "",
          },
        ],
      }}
    />
  );
  const table = screen.getByRole("table", { name: "Squad Meetings and EPR participation" });
  expect(within(table).getByText("Skipped")).toBeVisible();
});

it("prints no management reviews once there is no target", () => {
  const retired = { ...scorecard, targets: { reviews_per_year: 0 } };
  render(<TLScorecardVisualPrint payload={{ ...data, scorecard: retired }} />);
  expect(screen.queryByText("Management reviews")).not.toBeInTheDocument();
  expect(screen.queryByText("Review deliveries vs target")).not.toBeInTheDocument();
});

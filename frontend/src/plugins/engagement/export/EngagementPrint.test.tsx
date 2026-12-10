import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import EngagementReportPrint from "./EngagementReportPrint";
import EngagementVisualPrint from "./EngagementVisualPrint";

const month = "2026-06-01";
const payload = {
  subject: "Sample Team",
  period: "June 2026",
  generated_at: "2026-06-15T10:00:00Z",
  viewer: "Sample Leader",
  scope: "month",
  year: 2026,
  summary: {
    engagement_score: 88.5,
    avg_tta_hours: 2.4,
    approval_rate_pct: 90,
    breaches: 0,
    on_time_pct: 95,
    team_size: 4,
    active_submitters: 3,
    resubmission_count: 0,
    decisions_during_leave: 0,
    decisions_on_holidays: 0,
  },
  trend: [{ month, engagement_score: 88.5, avg_tta_hours: 2.4 }],
  team_breakdown: [
    {
      id: 1,
      team_name: "A long Engineering and Coordination team name",
      engagement_score: null,
      metrics: {
        leave: {
          submitted: 5,
          decided: 4,
          approved: 4,
          rejected: 0,
          judgeable: 5,
          on_time: 4,
          breaches: 0,
          pending_past_deadline: 0,
          aging: { "<4h": 4 },
        },
      },
    },
  ],
};

it("renders a single four-column year summary and preserves the headline score", () => {
  render(<EngagementReportPrint payload={{ ...payload, scope: "year", period: "2026" }} />);
  expect(screen.getByRole("heading", { name: "TL Engagement Report" })).toBeVisible();
  expect(screen.getByText("88.5")).toHaveClass("print-kpi-value");
  const table = screen.getByRole("table", { name: "Full-year request breakdown" });
  expect(
    within(table)
      .getAllByRole("columnheader")
      .map((cell) => cell.textContent)
  ).toEqual(["Metric", "Leave", "Overtime", "Standby"]);
  expect(within(table).getByRole("row", { name: "Submitted 5 0 0" })).toBeVisible();
  expect(screen.getAllByRole("figure")).toHaveLength(1);
});

it("renders aging legend swatches and keeps missing team scores distinct from zero", () => {
  const { container } = render(<EngagementVisualPrint payload={payload} />);
  expect(screen.getByRole("heading", { name: "TL Engagement Visual Report" })).toBeVisible();
  const aging = screen.getByRole("figure", { name: /approval aging/i });
  expect(within(aging).getByText("Leave")).toBeVisible();
  expect(aging.querySelector('[style*="var(--color-leave)"]')).toBeInTheDocument();
  expect(container.querySelector(".recharts-surface")).toBeInTheDocument();
  expect(screen.getByText(/No data for A long Engineering/)).toBeVisible();
});

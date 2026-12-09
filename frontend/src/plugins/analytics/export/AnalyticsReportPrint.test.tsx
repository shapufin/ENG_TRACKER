import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import AnalyticsReportPrint from "./AnalyticsReportPrint";

const payload = {
  title: "Analytics Report",
  generated_at: "2026-12-09T10:00:00Z",
  viewer: "Ada Min",
  generated_by: null,
  period: "2026-11-01 to 2026-11-30",
  filters: { teams: ["Platform"], statuses: [], categories: [], user_count: 0 },
  kpis: { leave_days: 3.5, ot_hours: 12, standby_hours: 8, records: 6 },
  trend: [
    { label: "10 Nov", leave_days: 1, ot_hours: 5, standby_hours: 0 },
    { label: "11 Nov", leave_days: 2.5, ot_hours: 7, standby_hours: 8 },
  ],
  breakdown: [
    { user: "Wes Work", team: "Platform", ot_hours: 12, standby_hours: 8, leave_days: 3.5, leave_count: 2 },
    { user: "Zoe Zero", team: "Unassigned", ot_hours: 0, standby_hours: 0, leave_days: 0, leave_count: 0 },
  ],
};

it("renders the cover with the period and the filters in force", () => {
  render(<AnalyticsReportPrint payload={payload} />);

  expect(screen.getByRole("heading", { name: "Analytics Report" })).toBeVisible();
  expect(screen.getByText("2026-11-01 to 2026-11-30")).toBeVisible();
  expect(
    screen.getByText(
      "Teams: Platform | People: everyone | Statuses: pending and approved | Categories: leave, overtime, standby"
    )
  ).toBeVisible();
  expect(screen.getByText(/for Ada Min/)).toBeVisible();
});

it("renders the KPI strip, both trend charts and the per-person breakdown", () => {
  const { container } = render(<AnalyticsReportPrint payload={payload} />);

  expect(screen.getByText("3.5", { selector: ".print-kpi-value" })).toBeVisible();
  expect(screen.getByText("12", { selector: ".print-kpi-value" })).toBeVisible();
  expect(screen.getByText("6", { selector: ".print-kpi-value" })).toBeVisible();
  expect(screen.getByRole("figure", { name: /overtime and standby hours/i })).toBeVisible();
  expect(screen.getByRole("figure", { name: /leave days/i })).toBeVisible();
  expect(container.querySelector(".recharts-surface")).toBeInTheDocument();
  const table = screen.getByRole("table", { name: "Breakdown by person" });
  expect(within(table).getByRole("row", { name: "Wes Work Platform 12 8 3.5 2" })).toBeVisible();
  expect(within(table).getByRole("row", { name: "Zoe Zero Unassigned 0 0 0 0" })).toBeVisible();
});

it("names a scheduled run instead of a viewer", () => {
  render(
    <AnalyticsReportPrint
      payload={{ ...payload, viewer: null, generated_by: "Scheduled report: Weekly OT" }}
    />
  );

  expect(screen.getByText(/by Scheduled report: Weekly OT/)).toBeVisible();
  expect(screen.queryByText(/for Ada Min/)).not.toBeInTheDocument();
});

it("charts only the categories the filter kept", () => {
  render(
    <AnalyticsReportPrint
      payload={{ ...payload, filters: { ...payload.filters, categories: ["overtime"] } }}
    />
  );

  expect(screen.getByRole("figure", { name: /overtime and standby hours/i })).toBeVisible();
  expect(screen.queryByRole("figure", { name: /^leave days/i })).not.toBeInTheDocument();
});

it("says so instead of printing empty charts when nothing matches", () => {
  render(
    <AnalyticsReportPrint
      payload={{
        ...payload,
        kpis: { leave_days: 0, ot_hours: 0, standby_hours: 0, records: 0 },
        trend: [],
        breakdown: [],
      }}
    />
  );

  expect(screen.getByText("No records match these filters.")).toBeVisible();
  expect(screen.queryByRole("figure")).not.toBeInTheDocument();
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
});

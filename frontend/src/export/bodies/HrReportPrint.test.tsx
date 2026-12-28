import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import HrReportPrint from "./HrReportPrint";

const payload = {
  title: "HR Report",
  viewer: "Hana Resources",
  generated_at: "2026-12-09T10:00:00Z",
  start_date: "2026-06-01",
  end_date: "2026-06-30",
  filters: [{ label: "Manager", value: "Mara Lead" }],
  summary: {
    overtime: { total_hours: 7, total_entries: 4, approved_hours: 6, pending_count: 1 },
    standby: { total_hours: 9, total_entries: 2, approved_hours: 9, pending_count: 0 },
    leave: { total_requests: 2, total_days: 4, approved_days: 4, pending_count: 0 },
  },
  trend: {
    group_by: "month",
    overtime: [
      { time_unit: "2026-05-01", total_hours: 3, entries: 1 },
      { time_unit: "2026-06-01", total_hours: 7, entries: 4 },
    ],
    standby: [{ time_unit: "2026-06-01", total_hours: 9, entries: 2 }],
    leave: [],
  },
  insights: { overtime_increase: 133.3, leave_utilization: null, standby_hours: 9 },
  top_leaders: [{ id: 5, name: "Mara Lead", rank: 1, total_hours: 16, team_name: null }],
  leave: {
    rows: [
      {
        id: 1,
        employee: "Ana Test",
        type: "Sick Leave",
        start_date: "2026-05-29",
        end_date: "2026-06-02",
        days: 2,
        status: "approved",
      },
    ],
    total: 1200,
    truncated: true,
  },
};

it("prints the filters on the cover and the summary figures in the KPI strip", () => {
  render(<HrReportPrint payload={payload} />);

  expect(screen.getByRole("heading", { name: "HR Report" })).toBeVisible();
  expect(screen.getByText("Manager: Mara Lead")).toBeVisible();
  expect(screen.getByText("01/06/2026 to 30/06/2026")).toBeVisible();
  expect(
    screen.getByText("Hana Resources", { exact: false, selector: ".print-cover-meta" })
  ).toBeVisible();
  expect(screen.getByText("Overtime hours", { selector: "dt" })).toBeVisible();
  expect(screen.getByText("7", { selector: ".print-kpi-value" })).toBeVisible();
  expect(screen.getByText("9", { selector: ".print-kpi-value" })).toBeVisible();
  expect(screen.getByText("1", { selector: ".print-kpi-value" })).toBeVisible();
});

it("draws the monthly trend and prints insights without inventing missing figures", () => {
  const { container } = render(<HrReportPrint payload={payload} />);

  expect(
    screen.getByRole("figure", { name: /overtime and standby hours per month/i })
  ).toBeVisible();
  expect(container.querySelector(".recharts-surface")).toBeInTheDocument();
  const insights = screen.getByRole("table", { name: "Insights" });
  expect(
    within(insights).getByRole("row", { name: "Overtime change vs previous period 133.3 %" })
  ).toBeVisible();
  expect(
    within(insights).getByRole("row", { name: "Vacation days used (year to date) N/A" })
  ).toBeVisible();
});

it("ranks Managers, lists leave clipped to the range and says when the list was shortened", () => {
  render(<HrReportPrint payload={payload} />);

  const leaders = screen.getByRole("table", { name: "Top Managers by approved hours" });
  expect(within(leaders).getByRole("row", { name: "1 Mara Lead 16" })).toBeVisible();
  expect(within(leaders).queryByRole("columnheader", { name: "Team" })).not.toBeInTheDocument();
  const leave = screen.getByRole("table", { name: "Leave requests in the range (1200)" });
  expect(
    within(leave).getByRole("row", {
      name: "Ana Test Sick Leave 29/05/2026 - 02/06/2026 2 approved",
    })
  ).toBeVisible();
  expect(screen.queryByText("None")).not.toBeInTheDocument();
  expect(screen.getByText("29/05/2026 - 02/06/2026")).toHaveClass("whitespace-nowrap");
  expect(screen.getByText(/Showing the first 1 of 1200 leave requests/)).toBeVisible();
});

it("leaves out the trend, the leave list and the note when there is nothing to show", () => {
  render(
    <HrReportPrint
      payload={{
        ...payload,
        trend: { group_by: "month", overtime: [], standby: [], leave: [] },
        leave: { rows: [], total: 0, truncated: false },
      }}
    />
  );
  expect(screen.queryByRole("figure")).not.toBeInTheDocument();
  expect(screen.queryByRole("table", { name: /Leave requests/ })).not.toBeInTheDocument();
  expect(screen.queryByText("List shortened")).not.toBeInTheDocument();
});

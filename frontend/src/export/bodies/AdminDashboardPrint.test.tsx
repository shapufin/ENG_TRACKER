import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import AdminDashboardPrint from "./AdminDashboardPrint";

const payload = {
  title: "Admin Dashboard",
  viewer: "Ada Min",
  generated_at: "2026-12-09T10:00:00Z",
  overview: {
    headcount: { active_users: 42, total_users: 50, new_hires_30d: 3 },
    coverage_gaps: { teams_without_leader: 2, users_without_team: 0 },
    pending_backlog: {
      overtime: { count: 4, hours: 11.5 },
      standby: { count: 1, hours: 8 },
      leave: { count: 2, days: 3.5 },
    },
    month_hours: { overtime: 120.5, standby: 40 },
    approval_aging: {
      buckets: ["0-3d", "4-7d", "8-14d", "15d+"],
      overtime: [3, 1, 0, 0],
      standby: [1, 0, 0, 0],
      leave: [0, 2, 0, 0],
    },
  },
  trends: {
    months: ["2026-10", "2026-11", "2026-12"],
    hours: { overtime: [10, 20, 30], standby: [1, 2, 3], pending_overtime: [0, 1, 2] },
    leave_days: { vacation: [1, 2, 3], sick: [0, 1, 0], recovery_holiday: [0, 0, 1] },
    overtime_by_client: [
      { name: "Alpha", hours: 90, share_pct: 75 },
      { name: "Other", hours: 30, share_pct: 25 },
    ],
    team_comparison: [
      { team_id: 1, name: "Platform", team_size: 5, overtime_hours: 50, standby_hours: 10, leave_days: 4, overtime_per_capita: 10 },
      { team_id: 2, name: "Empty", team_size: 0, overtime_hours: 0, standby_hours: 0, leave_days: 0, overtime_per_capita: null },
    ],
  },
  people: {
    approver_sla: [
      { user_id: 7, name: "Lea Lead", decisions_30d: 12, approval_rate_pct: 91.7, avg_decision_hours: 3.4 },
    ],
    rejections: {
      month: "2026-12",
      by_type: { overtime: 2, standby: 0, leave: 1 },
      top_reasons: [{ reason: "duplicate", count: 2 }],
    },
  },
};

it("renders the cover, KPI strip and both monthly charts with their values", () => {
  const { container } = render(<AdminDashboardPrint payload={payload} />);

  expect(screen.getByRole("heading", { name: "Admin Dashboard" })).toBeVisible();
  expect(screen.getByText("Ada Min", { exact: false, selector: ".print-cover-meta" })).toBeVisible();
  expect(screen.getByText("Active users", { selector: "dt" })).toBeVisible();
  expect(screen.getByText("42", { selector: ".print-kpi-value" })).toBeVisible();
  expect(screen.getByText("7", { selector: ".print-kpi-value" })).toBeVisible();
  expect(screen.getByText("120.5", { selector: ".print-kpi-value" })).toBeVisible();
  expect(screen.getByRole("figure", { name: /approved and pending hours per month/i })).toBeVisible();
  expect(screen.getByRole("figure", { name: /approved leave days per month/i })).toBeVisible();
  expect(container.querySelector(".recharts-surface")).toBeInTheDocument();
  const values = screen.getByRole("table", { name: "Hours per month: values" });
  expect(within(values).getByRole("row", { name: "Dec 26 30 3 2" })).toBeVisible();
});

it("prints the backlog, aging, team and approver tables", () => {
  render(<AdminDashboardPrint payload={payload} />);

  const backlog = screen.getByRole("table", { name: "Pending requests" });
  expect(within(backlog).getByRole("row", { name: "Leave 2 3.5 days" })).toBeVisible();
  const aging = screen.getByRole("table", { name: "Pending approvals by age" });
  expect(within(aging).getByRole("row", { name: "4-7d 1 0 2" })).toBeVisible();
  const teams = screen.getByRole("table", { name: "Teams this month" });
  expect(within(teams).getByRole("row", { name: "Platform 5 50 10 4 10" })).toBeVisible();
  expect(within(teams).getByRole("row", { name: "Empty 0 0 0 0 N/A" })).toBeVisible();
  const approvers = screen.getByRole("table", { name: "Approver response, last 30 days" });
  expect(within(approvers).getByRole("row", { name: "Lea Lead 12 91.7 3.4" })).toBeVisible();
});

it("lists rejections and only the coverage gaps that exist", () => {
  render(<AdminDashboardPrint payload={payload} />);

  const rejections = screen.getByRole("table", { name: "Rejections in Dec 26" });
  expect(within(rejections).getByRole("row", { name: "Overtime rejected 2" })).toBeVisible();
  expect(within(rejections).getByRole("row", { name: "Reason: duplicate 2" })).toBeVisible();
  expect(screen.getByText("Teams without a Line Manager: 2")).toBeVisible();
  expect(screen.queryByText(/Users without a team/)).not.toBeInTheDocument();
});

it("omits the client chart and approver table when there is no data", () => {
  const empty = {
    ...payload,
    trends: { ...payload.trends, overtime_by_client: [] },
    people: { ...payload.people, approver_sla: [] },
  };
  render(<AdminDashboardPrint payload={empty} />);

  expect(screen.queryByRole("figure", { name: /overtime by client/i })).not.toBeInTheDocument();
  expect(screen.queryByRole("table", { name: /approver response/i })).not.toBeInTheDocument();
});

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TeamPerformanceKpis, TeamSlaStandings } from "./TeamPerformanceSummary";

const stats = { total: 10, members: 2, avgRes: 4, sla: 90 };
const member = (user_id: number, sla: number | null) => ({
  user_id,
  name: `Member ${user_id}`,
  total_tickets: 1,
  sla_compliance_pct: sla,
});

describe("team figures", () => {
  it("shows the team's median and slowest-tail resolution", () => {
    render(<TeamPerformanceKpis stats={stats} period="month" p50={3.5} p90={12} />);
    expect(screen.getByText("P50 3.5h · P90 12h")).toBeInTheDocument();
  });

  it("omits the percentiles when there are none", () => {
    render(<TeamPerformanceKpis stats={stats} period="month" p50={null} p90={null} />);
    expect(screen.queryByText(/P50/)).not.toBeInTheDocument();
  });

  it("counts members per SLA band over everyone with SLA data, not just the ranked five", () => {
    render(
      <TeamSlaStandings
        members={[100, 100, 90, 85, 80, 79, 50, null].map((sla, i) => member(i + 1, sla))}
      />
    );
    expect(screen.getByRole("list", { name: "Members by SLA band" })).toHaveTextContent(
      "2 at 100%3 at 80–99%2 below 80%"
    );
  });
});

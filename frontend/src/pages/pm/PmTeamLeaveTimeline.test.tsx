import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PmTeamLeaveTimeline } from "./PmTeamLeaveTimeline";
import type { PmWorkspaceLeaveRow } from "@/services/pmWorkspaceService";

vi.mock("./PmEmployeeDrawer", () => ({
  PmEmployeeDrawer: ({ member }: { member: { name: string } }) => (
    <button>Open {member.name}</button>
  ),
}));
vi.mock("./PmLineManagerLeaveDrawer", () => ({
  PmLineManagerLeaveDrawer: () => <button>Open manager history</button>,
}));

describe("PmTeamLeaveTimeline", () => {
  it("explains timeline states and counts distinct people on each day", () => {
    const row = {
      id: 1,
      user_id: 9,
      user_name: "Employee A",
      is_line_manager: false,
      start_date: "2026-12-15",
      end_date: "2026-12-15",
      status: "approved",
      request_type: "vacation",
      days_in_window: 1,
    } as PmWorkspaceLeaveRow;
    render(
      <PmTeamLeaveTimeline
        rows={[row, { ...row, id: 2 }, { ...row, id: 3, user_id: 10 }]}
        year={2026}
        month={11}
        today="2026-12-15"
      />
    );
    expect(screen.getByText("Line Manager approved")).toBeInTheDocument();
    expect(screen.getByText("Employee pending Line Manager")).toBeInTheDocument();
    expect(screen.getByLabelText(/15 December 2026.*today.*2 people/i)).toBeInTheDocument();
    expect(screen.getByText(/not a staffing guarantee/i)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: /Employee A.*approved/i })[0]);
    expect(screen.getByText(/1 business day in this month/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /close leave details/i }));
    expect(
      screen.queryByRole("region", { name: "Selected leave event details" })
    ).not.toBeInTheDocument();
  });
  it("gives each person one row and lists people without leave", () => {
    const row = {
      id: 1,
      user_id: 9,
      user_name: "Employee A",
      is_line_manager: false,
      start_date: "2026-12-07",
      end_date: "2026-12-09",
      status: "approved",
      request_type: "vacation",
    } as PmWorkspaceLeaveRow;
    const member = {
      id: 9,
      name: "Employee A",
      team_name: null,
      seniority: null,
      techs: [],
      clients: ["Client A"],
      on_leave_today: false,
      balance: { year: 2026, allowance: 20, carry_over: 2, used: 5, pending: 0, remaining: 17 },
    };
    const props = {
      year: 2026,
      month: 11,
      members: [member, { ...member, id: 10, name: "Free B" }],
    };
    const rows = [
      row,
      { ...row, id: 2, start_date: "2026-12-20", end_date: "2026-12-21" },
      {
        ...row,
        id: 3,
        start_date: "2026-12-08",
        end_date: "2026-12-08",
        status: "pending" as const,
      },
    ];
    const view = render(<PmTeamLeaveTimeline {...props} rows={rows} showEveryone />);
    expect(screen.getAllByText("Employee A")).toHaveLength(1);
    expect(screen.getByText("Free B")).toBeInTheDocument();
    expect(screen.getAllByText("5/22")).toHaveLength(2);
    const lane = (name: RegExp) => screen.getByRole("button", { name }).style.gridRow;
    // The overlapping request gets its own line; the later one reuses the first.
    expect(lane(/08\/12\/2026/)).not.toBe(lane(/07\/12\/2026/));
    expect(lane(/20\/12\/2026/)).toBe(lane(/07\/12\/2026/));
    view.rerender(<PmTeamLeaveTimeline {...props} rows={rows} />);
    expect(screen.queryByText("Free B")).not.toBeInTheDocument();
  });
  it("renders a clipped cross-month event with accessible details", () => {
    const row = {
      id: 1,
      user_id: 9,
      user_name: "Employee A",
      is_line_manager: false,
      start_date: "2026-12-30",
      end_date: "2027-01-03",
      status: "pending",
      request_type: "vacation",
      reason: "private sick note",
      rejection_reason: "private decision",
    } as PmWorkspaceLeaveRow;
    const view = render(
      <PmTeamLeaveTimeline
        rows={[row]}
        year={2026}
        month={11}
        today="2026-12-20"
        members={[
          {
            id: 9,
            name: "Employee A",
            team_name: null,
            seniority: null,
            techs: [],
            clients: [],
            on_leave_today: false,
            balance: null,
          },
        ]}
      />
    );
    const event = screen.getByRole("button", { name: /Employee A.*pending.*30\/12\/2026/i });
    expect(screen.getByRole("region", { name: "Team leave timeline" })).toBeInTheDocument();
    expect(event).toHaveAttribute("aria-pressed", "false");
    expect(event).toHaveAccessibleName(/continues next month/i);
    fireEvent.click(event);
    expect(event).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("status")).toHaveTextContent("Employee A");
    expect(screen.getByText(/Spans across month boundary/i)).toBeInTheDocument();
    expect(screen.getByText(/Pending Line Manager decision/i)).toBeInTheDocument();
    expect(screen.queryByText("private sick note")).not.toBeInTheDocument();
    expect(screen.queryByText("private decision")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open Employee A" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /close leave details/i }));
    expect(event).toHaveFocus();
    fireEvent.click(event);
    view.rerender(<PmTeamLeaveTimeline rows={[]} year={2026} month={11} />);
    expect(screen.getByRole("status")).toHaveTextContent("Selected leave is no longer visible.");
    view.rerender(<PmTeamLeaveTimeline rows={[row]} year={2026} month={11} />);
    expect(screen.getByRole("button", { name: /Employee A.*pending/i })).toHaveAttribute(
      "aria-pressed",
      "false"
    );
    fireEvent.click(screen.getByRole("button", { name: /Employee A.*pending/i }));
    fireEvent.click(screen.getByRole("button", { name: /Employee A.*pending/i }));
    expect(screen.getByRole("button", { name: /Employee A.*pending/i })).toHaveAttribute(
      "aria-pressed",
      "false"
    );
    expect(screen.queryByText(/Pending Line Manager decision/i)).not.toBeInTheDocument();
  });
});

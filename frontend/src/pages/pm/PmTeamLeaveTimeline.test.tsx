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
        from="2026-12-01"
        to="2026-12-31"
        today="2026-12-15"
      />
    );
    expect(screen.getByText("Line Manager approved")).toBeInTheDocument();
    expect(screen.getByText("Employee pending Line Manager")).toBeInTheDocument();
    expect(screen.getByLabelText(/15 December 2026.*today.*2 people/i)).toBeInTheDocument();
    expect(screen.getByText(/not a staffing guarantee/i)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: /Employee A.*approved/i })[0]);
    expect(screen.getByText(/1 working day in this period/i)).toBeInTheDocument();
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
      from: "2026-12-01",
      to: "2026-12-31",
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
        from="2026-12-01"
        to="2026-12-31"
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
    expect(event).toHaveAccessibleName(/continues after these dates/i);
    fireEvent.click(event);
    expect(event).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("status")).toHaveTextContent("Employee A");
    expect(screen.getByText(/Runs past the dates shown/i)).toBeInTheDocument();
    expect(screen.getByText(/Pending Line Manager decision/i)).toBeInTheDocument();
    expect(screen.queryByText("private sick note")).not.toBeInTheDocument();
    expect(screen.queryByText("private decision")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open Employee A" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /close leave details/i }));
    expect(event).toHaveFocus();
    fireEvent.click(event);
    view.rerender(<PmTeamLeaveTimeline rows={[]} from="2026-12-01" to="2026-12-31" />);
    expect(screen.getByRole("status")).toHaveTextContent("Selected leave is no longer visible.");
    view.rerender(<PmTeamLeaveTimeline rows={[row]} from="2026-12-01" to="2026-12-31" />);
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
  it("spans any from/to range, crossing a year, and halves a half day", () => {
    const row = {
      id: 1,
      user_id: 10,
      user_name: "Lead L",
      is_line_manager: true,
      start_date: "2027-01-02",
      end_date: "2027-01-02",
      status: "approved",
      request_type: "vacation",
      days_in_window: 0.5,
      is_half_day: true,
      half_day_period: "afternoon",
    } as PmWorkspaceLeaveRow;
    render(
      <PmTeamLeaveTimeline
        rows={[row]}
        from="2026-12-30"
        to="2027-01-03"
        label="Lead L leave timeline"
        showLegend={false}
        showBalance={false}
        renderPerson={(item) => <a href="#person">{item.user_name}</a>}
      />
    );
    expect(screen.getByRole("region", { name: "Lead L leave timeline" })).toBeInTheDocument();
    expect(screen.queryByText("Line Manager approved")).not.toBeInTheDocument();
    expect(screen.queryByText("Days used")).not.toBeInTheDocument();
    expect(screen.getAllByRole("img")).toHaveLength(5);
    expect(screen.getByRole("link", { name: "Lead L" })).toBeInTheDocument();
    const bar = screen.getByRole("button", { name: /Lead L.*half day, afternoon/i });
    expect(bar.style.gridColumn).toBe("5 / span 1");
    expect(bar.style.width).toBe("50%");
  });
  const holidayRow = {
    id: 1,
    user_id: 9,
    user_name: "Employee With A Long Name",
    is_line_manager: false,
    start_date: "2026-12-07",
    end_date: "2026-12-09",
    status: "pending",
    request_type: "leave",
    days_in_window: 2,
    team_name: "Alpha",
    line_manager_ids: [10],
    seniority: null,
  } as unknown as PmWorkspaceLeaveRow;

  it("shades public holidays and gives names a tooltip", () => {
    render(
      <PmTeamLeaveTimeline
        rows={[holidayRow]}
        from="2026-12-07"
        to="2026-12-09"
        holidays={new Set(["2026-12-08"])}
      />
    );
    const day = screen.getByRole("img", { name: /8 December 2026, public holiday/ });
    expect(day).toHaveClass("bg-muted");
    expect(screen.getByTitle("Employee With A Long Name")).toBeInTheDocument();
  });

  it("lists dates, working days and status instead of bars on a phone", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(max-width: 767px)",
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    render(<PmTeamLeaveTimeline rows={[holidayRow]} from="2026-12-07" to="2026-12-09" />);
    const list = screen.getByRole("list", { name: "Team leave timeline" });
    expect(list).toHaveTextContent("07/12/2026 – 09/12/2026");
    expect(list).toHaveTextContent("2 working days");
    expect(list).toHaveTextContent("Pending Line Manager decision");
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});

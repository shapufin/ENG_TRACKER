import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ClusteredLeaveRequest } from "@/lib/leaveRangeGroups";
import type { DayGroupedOvertimeLog } from "@/lib/overtimeDayGroups";
import type { StandbyRotationLog } from "@/lib/standbyDayGroups";
import { TeamTableFooter } from "./TeamTableFooter";

describe("TeamTableFooter", () => {
  it("uses day and block counts in range mode and entry counts in list mode", () => {
    const overtimeRows = [
      { id: 1, date: "2026-11-24", hours: 2, blocks: [{ id: 1 }, { id: 2 }] },
      { id: 2, date: "2026-11-25", hours: 3 },
    ];

    const { rerender } = render(
      <TeamTableFooter
        activeTab="overtime"
        displayOvertime={overtimeRows as unknown as DayGroupedOvertimeLog[]}
        displayStandby={[]}
        displayLeaves={[]}
        isRangeMode
      />
    );

    expect(screen.getByText(/Showing 2 days \(3 blocks\) across 1 month/)).toBeInTheDocument();
    expect(screen.getByText("5.0h total")).toBeInTheDocument();
    expect(screen.getByText(/Multiple overtime blocks on the same day/)).toBeInTheDocument();

    rerender(
      <TeamTableFooter
        activeTab="overtime"
        displayOvertime={overtimeRows as unknown as DayGroupedOvertimeLog[]}
        displayStandby={[]}
        displayLeaves={[]}
        isRangeMode={false}
      />
    );

    expect(screen.getByText(/Showing 2 entries across 1 month/)).toBeInTheDocument();
    expect(screen.queryByText(/Multiple overtime blocks on the same day/)).not.toBeInTheDocument();
  });

  it("counts standby days, shifts and non-rejected hours", () => {
    render(
      <TeamTableFooter
        activeTab="standby"
        displayOvertime={[]}
        displayStandby={
          [
            {
              id: 1,
              date: "2026-11-15",
              hours: 10,
              day_count: 2,
              segments: [
                { id: 1, hours: 4, status: "approved" },
                { id: 2, hours: 6, status: "approved" },
              ],
            },
          ] as unknown as StandbyRotationLog[]
        }
        displayLeaves={[]}
        isRangeMode
      />
    );

    expect(screen.getByText(/Showing 2 days \(2 shifts\) across 1 month/)).toBeInTheDocument();
    expect(screen.getByText("10h total")).toBeInTheDocument();
  });

  it("keeps rejected leave requests in the count but excludes rejected days", () => {
    render(
      <TeamTableFooter
        activeTab="leave"
        displayOvertime={[]}
        displayStandby={[]}
        displayLeaves={
          [
            {
              id: 1,
              user: 1,
              start_date: "2026-11-10",
              end_date: "2026-11-12",
              days_requested: 3,
              status: "rejected",
            },
            {
              id: 2,
              user: 2,
              start_date: "2026-11-30",
              end_date: "2026-12-02",
              days_requested: 3,
              status: "approved",
            },
          ] as unknown as ClusteredLeaveRequest[]
        }
        isRangeMode
      />
    );

    expect(screen.getByText(/Showing 2 requests across 2 months/)).toBeInTheDocument();
    expect(screen.getByText("3d total")).toBeInTheDocument();
  });
});

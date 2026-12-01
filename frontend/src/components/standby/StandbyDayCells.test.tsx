import { describe, it, expect } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { StandbyHoursCell } from "./StandbyDayCells";
import type { DayGroupedStandbyLog } from "@/lib/standbyDayGroups";
import type { StandbyLog } from "@/types";
import type { AppCellContext } from "@/components/ui/tableTypes";

function makeCtx(log: DayGroupedStandbyLog): AppCellContext<StandbyLog> {
  return {
    row: { original: log },
    table: { getRowModel: () => ({ rows: [{ original: log }] }) },
  } as unknown as AppCellContext<StandbyLog>;
}

describe("StandbyHoursCell", () => {
  it("collapses multi-segment standby shifts by default and expands on click", () => {
    const log = {
      id: 42,
      user: 1,
      date: "2026-10-10",
      hours: "39.00",
      status: "pending",
      segments: [
        {
          id: 101,
          start_time: "18:00:00",
          end_time: "09:00:00",
          hours: "15.00",
          status: "pending",
        },
        {
          id: 102,
          start_time: "00:00:00",
          end_time: "23:59:00",
          hours: "24.00",
          status: "pending",
        },
      ],
    } as unknown as DayGroupedStandbyLog;

    render(<StandbyHoursCell {...makeCtx(log)} />);

    expect(screen.getByText("39h")).toBeInTheDocument();
    const toggle = screen.getByRole("button", { name: /Expand 2 standby shifts/i });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText(/\(24h\)/)).not.toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(/18:00–09:00 \(15h\)/)).toBeInTheDocument();
    expect(screen.getByText(/00:00–23:59 \(24h\)/)).toBeInTheDocument();
  });
});

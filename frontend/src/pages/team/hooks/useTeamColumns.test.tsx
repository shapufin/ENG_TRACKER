import { describe, expect, it, vi } from "vitest";
import { render, renderHook, screen, fireEvent } from "@testing-library/react";
import type { ReactNode } from "react";
import { useTeamColumns } from "./useTeamColumns";
import type { AppColumnDef } from "@/components/ui/tableTypes";

const noopMut = { mutate: vi.fn(), isPending: false };

const hookArgs = () =>
  [vi.fn(), vi.fn(), noopMut, noopMut, noopMut, noopMut, noopMut, noopMut] as const;

type AnyRow = Record<string, unknown> & { id: number; user: number; status: string };

const renderCell = (col: AppColumnDef<AnyRow> | undefined, original: AnyRow): ReactNode => {
  if (!col || typeof col.cell !== "function") return null;
  const cell = col.cell as unknown as (ctx: { row: { original: AnyRow } }) => ReactNode;
  return cell({ row: { original } });
};

const overtimeRow = (over: Partial<AnyRow>): AnyRow => ({
  id: 5,
  user: 7,
  user_name: "alice",
  user_full_name: "Alice Anderson",
  user_code: "EMP-7",
  status: "pending",
  ...over,
});

describe("useTeamColumns", () => {
  it("distributes flex sizing across all data columns rather than only Employee", () => {
    const { result } = renderHook(() => useTeamColumns(...hookArgs()));

    const sets = [
      result.current.getOvertimeColumns,
      result.current.getStandbyColumns,
      result.current.getLeaveColumns,
    ];

    for (const columns of sets) {
      const dataColumns = columns.filter((col) => col.id !== "actions");
      const actionsCol = columns.find((col) => col.id === "actions");

      expect(dataColumns.length).toBeGreaterThan(1);
      for (const col of dataColumns) {
        expect(col.meta?.flex).toBe(true);
        expect(typeof col.header).toBe("string");
      }
      expect(actionsCol?.meta?.actionsDisplay).toBe("column");
    }
  });

  it("leave columns have no Overlap column in any grouping mode", () => {
    for (const isRangeMode of [true, false]) {
      const { result } = renderHook(() => useTeamColumns(...hookArgs(), isRangeMode));
      const cols = result.current.getLeaveColumns;
      expect(cols.map((c) => c.id)).not.toContain("overlap");
      expect(cols.map((c) => c.header)).not.toContain("Overlap");
    }
  });

  it("employee cell shows 'team · manager' subtitle when available, else the code", () => {
    const meta = new Map([[7, { teamNames: ["Alpha"], italianTlName: "Manager Jane" }]]);
    const { result } = renderHook(() => useTeamColumns(...hookArgs(), false, meta));
    const employeeCol = result.current.getOvertimeColumns.find((c) => c.id === "user_name");

    const { unmount } = render(
      <>
        {renderCell(employeeCol as unknown as AppColumnDef<AnyRow>, {
          ...overtimeRow({ team_name: "Alpha" }),
        })}
      </>
    );
    expect(screen.getByText("Alpha · Manager Jane")).toBeInTheDocument();
    unmount();

    render(
      <>
        {renderCell(
          employeeCol as unknown as AppColumnDef<AnyRow>,
          overtimeRow({ user: 99, team_name: undefined })
        )}
      </>
    );
    // No team/manager fields -> falls back to the employee code.
    expect(screen.getByText("EMP-7")).toBeInTheDocument();
    expect(screen.queryByText(/Manager Jane/)).not.toBeInTheDocument();
  });

  it("status cell is a plain icon + coloured label, never a rounded pill", () => {
    const { result } = renderHook(() => useTeamColumns(...hookArgs()));
    const statusCol = result.current.getOvertimeColumns.find((c) => c.id === "status");

    for (const [status, label] of [
      ["approved", "Approved"],
      ["pending", "Pending"],
      ["rejected", "Rejected"],
    ] as const) {
      const { container, unmount } = render(
        <>{renderCell(statusCol as unknown as AppColumnDef<AnyRow>, overtimeRow({ status }))}</>
      );
      expect(screen.getByText(label)).toBeInTheDocument();
      expect(container.querySelector(".rounded-full")).toBeNull();
      unmount();
    }
  });

  it("approve, reject and view are boxed h-7 w-7 buttons that never hover-hide", () => {
    const { result } = renderHook(() => useTeamColumns(...hookArgs()));
    const actionsCol = result.current.getOvertimeColumns.find((c) => c.id === "actions");

    render(<>{renderCell(actionsCol as unknown as AppColumnDef<AnyRow>, overtimeRow({}))}</>);

    for (const name of ["View 5", "Approve 5", "Reject 5"]) {
      const btn = screen.getByRole("button", { name });
      expect(btn.className).toContain("h-7");
      expect(btn.className).toContain("w-7");
      expect(btn.className).not.toContain("opacity-0");
      expect(btn.className).not.toContain("pointer-fine");
      expect(btn.className).toContain("focus-visible:ring-2");
      expect(btn.className).toContain("focus-visible:ring-ring");
      expect(btn.className).toContain("focus-visible:outline-hidden");
    }
    expect(screen.getByRole("button", { name: "Approve 5" }).className).toContain("border");
    expect(screen.getByRole("button", { name: "Reject 5" }).className).toContain("border");
  });

  it("merges Payroll and Ticket ID into one 'Payroll & ticket' column on overtime", () => {
    const { result } = renderHook(() => useTeamColumns(...hookArgs()));
    const overtime = result.current.getOvertimeColumns;
    const ids = overtime.map((c) => c.id);
    const headers = overtime.map((c) => c.header);

    expect(ids).toContain("payroll_ticket");
    expect(ids).not.toContain("payroll_period");
    expect(ids).not.toContain("ticket_references");
    expect(headers).toContain("Payroll & ticket");
    expect(headers).not.toContain("Payroll");
    expect(headers).not.toContain("Ticket ID");
    // Priority 3 so the merged column hides first at narrow widths.
    expect(overtime.find((c) => c.id === "payroll_ticket")?.meta?.priority).toBe(3);

    const merged = overtime.find((c) => c.id === "payroll_ticket");
    render(
      <>
        {renderCell(
          merged as unknown as AppColumnDef<AnyRow>,
          overtimeRow({ is_carried_over: false, ticket_references: ["ENG-1"] })
        )}
      </>
    );
    expect(screen.getByText("Same month")).toBeInTheDocument();
    expect(screen.getByText("ENG-1")).toBeInTheDocument();
  });

  it("overtime hours cell shows hours on line 1 and the block range on line 2", () => {
    const { result } = renderHook(() => useTeamColumns(...hookArgs(), true));
    const hoursCol = result.current.getOvertimeColumns.find((c) => c.id === "hours");

    const { unmount } = render(
      <>
        {renderCell(
          hoursCol as unknown as AppColumnDef<AnyRow>,
          overtimeRow({
            hours: 4,
            blocks: [
              {
                id: 1,
                start_time: "18:30:00",
                end_time: "21:00:00",
                hours: 2,
                status: "pending",
              },
              {
                id: 2,
                start_time: "22:00:00",
                end_time: "23:00:00",
                hours: 2,
                status: "pending",
              },
            ],
          })
        )}
      </>
    );

    const hours = screen.getByText("4h");
    expect(hours.className).toContain("font-mono");
    expect(hours.className).toContain("tabular-nums");
    const range = screen.getByText(/18:30-21:00/);
    expect(range.textContent).toContain("+1 more");
    expect(range.className).toContain("font-mono");
    expect(range.className).toContain("text-muted-foreground");
    unmount();

    render(
      <>
        {renderCell(
          hoursCol as unknown as AppColumnDef<AnyRow>,
          overtimeRow({ hours: 2, start_time: "08:00:00", end_time: "10:00:00" })
        )}
      </>
    );
    expect(screen.getByText("08:00-10:00")).toBeInTheDocument();
    expect(screen.queryByText(/\+\d+ more/)).not.toBeInTheDocument();
  });

  it("overtime hours cell keeps the paid-window line (covered entries say so)", () => {
    const { result } = renderHook(() => useTeamColumns(...hookArgs(), true));
    const hoursCol = result.current.getOvertimeColumns.find((c) => c.id === "hours");

    const { unmount } = render(
      <>
        {renderCell(
          hoursCol as unknown as AppColumnDef<AnyRow>,
          overtimeRow({
            hours: 0,
            start_time: "09:20:00",
            end_time: "09:40:00",
            paid_window_start: "09:00:00",
            paid_window_end: "10:00:00",
          })
        )}
      </>
    );
    expect(screen.getByText("0h")).toBeInTheDocument();
    expect(screen.getByText("Covered by 09:00-10:00")).toBeInTheDocument();
    // Entry range still shows on its own line (differs from the paid window).
    expect(screen.getByText("09:20-09:40")).toBeInTheDocument();
    unmount();

    render(
      <>
        {renderCell(
          hoursCol as unknown as AppColumnDef<AnyRow>,
          overtimeRow({
            hours: 1.5,
            start_time: "09:00:00",
            end_time: "10:00:00",
            paid_window_start: "09:00:00",
            paid_window_end: "10:00:00",
          })
        )}
      </>
    );
    expect(screen.getByText("Block 09:00-10:00")).toBeInTheDocument();
    // Identical paid window and entry range collapse to one line.
    expect(screen.queryByText("09:00-10:00")).toBeNull();
  });

  it("overtime date cell is monospace tabular-nums in 'dd Mon' form", () => {
    const { result } = renderHook(() => useTeamColumns(...hookArgs()));
    const dateCol = result.current.getOvertimeColumns.find((c) => c.id === "date");

    render(
      <>
        {renderCell(
          dateCol as unknown as AppColumnDef<AnyRow>,
          overtimeRow({ date: "2026-11-24" })
        )}
      </>
    );

    const el = screen.getByText("24 Nov");
    expect(el.className).toContain("font-mono");
    expect(el.className).toContain("tabular-nums");
  });

  it("blocks column marks overlapping block times with an accessible img label", () => {
    const { result } = renderHook(() => useTeamColumns(...hookArgs(), true));
    const blocksCol = result.current.getOvertimeColumns.find((c) => c.id === "blocks");

    const overlapping = [
      { id: 1, start_time: "18:00:00", end_time: "20:00:00", hours: 2, status: "pending" },
      { id: 2, start_time: "19:00:00", end_time: "21:00:00", hours: 2, status: "pending" },
    ];
    const { unmount } = render(
      <>
        {renderCell(
          blocksCol as unknown as AppColumnDef<AnyRow>,
          overtimeRow({ blocks: overlapping })
        )}
      </>
    );
    expect(screen.getByRole("img", { name: "Overlapping block times" })).toBeInTheDocument();
    unmount();

    const disjoint = [
      { id: 1, start_time: "08:00:00", end_time: "10:00:00", hours: 2, status: "pending" },
      { id: 2, start_time: "18:00:00", end_time: "20:00:00", hours: 2, status: "pending" },
    ];
    render(
      <>
        {renderCell(
          blocksCol as unknown as AppColumnDef<AnyRow>,
          overtimeRow({ blocks: disjoint })
        )}
      </>
    );
    expect(screen.queryByRole("img", { name: "Overlapping block times" })).not.toBeInTheDocument();
  });

  it("non-pending rows keep only the always-visible view action", () => {
    const { result } = renderHook(() => useTeamColumns(...hookArgs()));
    const actionsCol = result.current.getOvertimeColumns.find((c) => c.id === "actions");

    render(
      <>
        {renderCell(
          actionsCol as unknown as AppColumnDef<AnyRow>,
          overtimeRow({ status: "approved" })
        )}
      </>
    );
    expect(screen.getByRole("button", { name: "View 5" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve 5" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reject 5" })).not.toBeInTheDocument();
  });

  it("keeps column identity across re-renders when useMutation returns a new object", () => {
    // `useMutation` returns a fresh object on every render; depending on it
    // rebuilt all three column arrays and invalidated the table's row model on
    // every parent render (Team Overview freeze, 2026-12-03).
    const stableOnView = vi.fn();
    const stableOnReject = vi.fn();
    const stableMutate = vi.fn();
    // Same `mutate` function, new wrapper object — exactly what useMutation does.
    const makeMutation = () => ({ mutate: stableMutate, isPending: false });
    let renders = 0;

    const { result, rerender } = renderHook(() => {
      renders += 1;
      return useTeamColumns(
        stableOnView,
        stableOnReject,
        makeMutation(),
        makeMutation(),
        makeMutation(),
        makeMutation(),
        makeMutation(),
        makeMutation()
      );
    });

    const first = result.current;
    rerender();

    expect(renders).toBe(2);
    expect(result.current.getOvertimeColumns).toBe(first.getOvertimeColumns);
    expect(result.current.getStandbyColumns).toBe(first.getStandbyColumns);
    expect(result.current.getLeaveColumns).toBe(first.getLeaveColumns);

    // The stable columns still dispatch to the mutation's `mutate`.
    const actionsCol = result.current.getOvertimeColumns.find((c) => c.id === "actions");
    render(<>{renderCell(actionsCol as unknown as AppColumnDef<AnyRow>, overtimeRow({}))}</>);
    fireEvent.click(screen.getByRole("button", { name: "Approve 5" }));
    expect(stableMutate).toHaveBeenCalledWith(5);
  });
});

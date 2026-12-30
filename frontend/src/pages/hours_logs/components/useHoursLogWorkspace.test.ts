import { describe, it, expect, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useHoursLogWorkspace } from "./useHoursLogWorkspace";

interface MockLog {
  id: number;
  date: string;
  hours: number | string;
  status: "pending" | "approved" | "rejected";
  payroll: "same_month" | "next_month" | "unassigned";
  clientKey: string;
  clientLabel: string;
  notes: string;
}

const EIGHT_LOGS: MockLog[] = [
  {
    id: 1,
    date: "2026-11-01",
    hours: "2.5",
    status: "approved",
    payroll: "same_month",
    clientKey: "c1",
    clientLabel: "SIAE",
    notes: "INC001",
  },
  {
    id: 2,
    date: "2026-11-01",
    hours: 0,
    status: "approved",
    payroll: "same_month",
    clientKey: "c1",
    clientLabel: "SIAE",
    notes: "Covered",
  },
  {
    id: 3,
    date: "2026-11-02",
    hours: "1.5",
    status: "pending",
    payroll: "next_month",
    clientKey: "c2",
    clientLabel: "MSC",
    notes: "INC002",
  },
  {
    id: 4,
    date: "2026-11-03",
    hours: 3,
    status: "approved",
    payroll: "same_month",
    clientKey: "c3",
    clientLabel: "PIAGGIO",
    notes: "RN003",
  },
  {
    id: 5,
    date: "2026-11-04",
    hours: 1,
    status: "rejected",
    payroll: "unassigned",
    clientKey: "c4",
    clientLabel: "ENEL",
    notes: "INC004",
  },
  {
    id: 6,
    date: "2026-11-05",
    hours: 2,
    status: "approved",
    payroll: "same_month",
    clientKey: "c5",
    clientLabel: "TIM",
    notes: "INC005",
  },
  {
    id: 7,
    date: "2026-11-06",
    hours: 1,
    status: "pending",
    payroll: "next_month",
    clientKey: "c2",
    clientLabel: "MSC",
    notes: "INC006",
  },
  {
    id: 8,
    date: "2026-11-07",
    hours: 2,
    status: "approved",
    payroll: "same_month",
    clientKey: "c1",
    clientLabel: "SIAE",
    notes: "INC007",
  },
];

describe("useHoursLogWorkspace", () => {
  const makeHook = (onScopeReset = vi.fn(), logs = EIGHT_LOGS) =>
    renderHook(() =>
      useHoursLogWorkspace({
        logs,
        getHours: (r) => Number(r.hours) || 0,
        getDate: (r) => r.date,
        getStatus: (r) => r.status,
        getPayrollCode: (r) => r.payroll,
        getFacetKey: (r) => r.clientKey,
        getFacetLabel: (_k, r) => r?.clientLabel ?? _k,
        matchesSearch: (r, q) =>
          r.clientLabel.toLowerCase().includes(q) || r.notes.toLowerCase().includes(q),
        onScopeReset,
      })
    );

  it("coerces numeric-string hours, includes zero-hour rows, and ranks mix with Other", () => {
    const { result } = makeHook();

    // Rejected hours have their own figure and are never part of the total, as on the server.
    expect(result.current.kpis.totalHours).toBe(12);
    expect(result.current.kpis.totalEntries).toBe(8);
    expect(result.current.kpis.approvedHours).toBe(9.5);
    expect(result.current.kpis.pendingHours).toBe(2.5);
    expect(result.current.kpis.rejectedHours).toBe(1);
    expect(result.current.kpis.approvedPercent).toBe(79);

    // Top 3 (SIAE 4.5, PIAGGIO 3, MSC 2.5) + Other (TIM 2; ENEL is only a rejected hour)
    expect(result.current.kpis.mixSegments.map((s) => s.label)).toEqual([
      "SIAE",
      "PIAGGIO",
      "MSC",
      "Other",
    ]);
    const other = result.current.kpis.mixSegments[3];
    expect(other.hours).toBe(2);
    expect(other.targetKeys.sort()).toEqual(["c4", "c5"]);
  });

  it("handles empty logs without NaN or division-by-zero", () => {
    const { result } = makeHook(vi.fn(), []);
    expect(result.current.kpis.totalHours).toBe(0);
    expect(result.current.kpis.approvedPercent).toBe(0);
    expect(result.current.kpis.mixSegments).toEqual([]);
  });

  it("combines filters, targets Other constituent keys, and clears scope on every change", () => {
    const onScopeReset = vi.fn();
    const { result } = makeHook(onScopeReset);

    act(() => result.current.toggleFacetKeys(["c4", "c5"]));
    expect(onScopeReset).toHaveBeenCalledTimes(1);
    expect(result.current.filteredLogs.map((r) => r.id)).toEqual([5, 6]);

    act(() => result.current.toggleStatus("approved"));
    expect(onScopeReset).toHaveBeenCalledTimes(2);
    expect(result.current.filteredLogs.map((r) => r.id)).toEqual([6]);
    // Raw KPIs stay scoped to the loaded range, unaffected by local filters
    expect(result.current.kpis.totalHours).toBe(12);

    act(() => result.current.resetFilters());
    expect(onScopeReset).toHaveBeenCalledTimes(3);
    expect(result.current.filteredLogs).toHaveLength(8);
    expect(result.current.activeFilterCount).toBe(0);
  });

  it("leaves rejected hours out of the filtered total and client mix unless Rejected is selected", () => {
    const { result } = renderHook(() =>
      useHoursLogWorkspace<MockLog>({
        logs: EIGHT_LOGS,
        getHours: (r) => Number(r.hours),
        getDate: (r) => r.date,
        getStatus: (r) => r.status,
        getPayrollCode: (r) => r.payroll,
        getFacetKey: (r) => r.clientKey,
        getFacetLabel: (_k, r) => r?.clientLabel ?? "",
        matchesSearch: () => true,
      })
    );
    const sum = (rows: MockLog[]) => rows.reduce((a, r) => a + Number(r.hours), 0);
    const counted = sum(EIGHT_LOGS.filter((r) => r.status !== "rejected"));
    const rejected = sum(EIGHT_LOGS.filter((r) => r.status === "rejected"));
    const mix = () => result.current.kpis.mixSegments.reduce((a, s) => a + s.hours, 0);

    expect(result.current.filteredStats.hours).toBe(counted);
    expect(mix()).toBe(counted);

    act(() => result.current.setStatus("rejected"));
    expect(result.current.filteredStats.hours).toBe(rejected);
    expect(mix()).toBe(counted + rejected);
  });
});

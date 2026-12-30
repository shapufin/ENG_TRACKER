import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LeaveRequest } from "@/types";
import { usePersonalDashboardItems } from "./usePersonalDashboardItems";

const leave = (id: number, start_date: string, end_date: string, status = "approved") =>
  ({ id, start_date, end_date, status, request_type: "vacation" }) as LeaveRequest;

const setup = (props: Partial<Parameters<typeof usePersonalDashboardItems>[0]> = {}) =>
  renderHook(() =>
    usePersonalDashboardItems({
      leaveUsedDays: 0,
      leaveAvailableDays: 0,
      recentActivity: [],
      ...props,
    })
  ).result.current;

describe("usePersonalDashboardItems", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // 00:30 on 16 December in Tirane, still the 15th in UTC.
    vi.setSystemTime(new Date("2026-12-15T23:30:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("measures leave used against the person's own allowance", () => {
    expect(setup({ leaveUsedDays: 11, leaveAvailableDays: 11 }).leaveGoalProgress).toBe(50);
    expect(setup({ leaveUsedDays: 0, leaveAvailableDays: 0 }).leaveGoalProgress).toBe(0);
  });

  it("lists only leave that has not ended, the nearest first", () => {
    const { upcomingLeaves } = setup({
      leaveData: {
        results: [
          leave(1, "2027-02-08", "2027-02-10"),
          leave(2, "2027-01-04", "2027-01-05", "pending"),
          leave(3, "2026-12-20", "2026-12-21", "rejected"),
          leave(4, "2026-12-14", "2026-12-16"),
          leave(5, "2026-12-14", "2026-12-15"),
        ],
      },
    });
    expect(upcomingLeaves.map((item) => item.id)).toEqual([4, 2, 1]);
  });
});

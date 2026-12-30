import { describe, it, expect, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import { useDashboardData } from "./useDashboardData";
import { usePersonalDashboardItems } from "@/pages/dashboard/hooks/usePersonalDashboardItems";
import { overtimeService } from "@/services/overtimeService";
import { standbyService } from "@/services/standbyService";
import { leaveService } from "@/services/leaveService";
import { dashboardService } from "@/services/dashboardService";
import { createWrapper } from "@/test/hookTestUtils";

vi.mock("@/services/overtimeService", () => ({
  overtimeService: { getLogs: vi.fn(), getSummary: vi.fn() },
}));
vi.mock("@/services/standbyService", () => ({
  standbyService: { getLogs: vi.fn(), getSummary: vi.fn() },
}));
vi.mock("@/services/leaveService", () => ({
  leaveService: { getRequests: vi.fn(), getUserBalanceSummary: vi.fn() },
}));
vi.mock("@/services/dashboardService", () => ({
  dashboardService: { getHRStats: vi.fn(), getHROverview: vi.fn() },
}));

describe("useDashboardData", () => {
  it("personalStandbyHours reflects the true total, not just the recent-activity page", async () => {
    // Personal dashboards cap the logs list at 5 rows (dashboardPageSize) for
    // the recent-activity feed/chart — with 5 rows summing to 5h but a real
    // total of 42h (more standby entries exist than the page shows), the
    // dashboard tile must show the server aggregate, not the page sum.
    vi.mocked(overtimeService.getLogs).mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    } as never);
    vi.mocked(overtimeService.getSummary).mockResolvedValue({
      total_hours: 0,
      total_entries: 0,
      approved_hours: 0,
      pending_hours: 0,
      rejected_hours: 0,
    });
    vi.mocked(standbyService.getLogs).mockResolvedValue({
      count: 20,
      next: null,
      previous: null,
      results: [{ hours: 1 }, { hours: 1 }, { hours: 1 }, { hours: 1 }, { hours: 1 }],
    } as never);
    vi.mocked(standbyService.getSummary).mockResolvedValue({
      total_hours: 42,
      total_entries: 20,
      approved_hours: 42,
      pending_hours: 0,
      rejected_hours: 0,
    });
    vi.mocked(leaveService.getRequests).mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    } as never);
    vi.mocked(leaveService.getUserBalanceSummary).mockResolvedValue({} as never);
    vi.mocked(dashboardService.getHRStats).mockResolvedValue({} as never);

    const queryClient = new QueryClient();
    const { result } = renderHook(
      () =>
        useDashboardData({
          userId: 1,
          isAdmin: false,
          isHR: false,
          selectedDashboard: "employee",
        }),
      { wrapper: createWrapper(queryClient) }
    );

    await waitFor(() => expect(result.current.personalStandbyHours).toBe(42));
  });

  it("vacationBalanceDays reflects the real remaining balance, not a page-capped sum of approved requests", async () => {
    vi.mocked(overtimeService.getLogs).mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    } as never);
    vi.mocked(overtimeService.getSummary).mockResolvedValue({
      total_hours: 0,
      total_entries: 0,
      approved_hours: 0,
      pending_hours: 0,
      rejected_hours: 0,
    });
    vi.mocked(standbyService.getLogs).mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    } as never);
    vi.mocked(standbyService.getSummary).mockResolvedValue({
      total_hours: 0,
      total_entries: 0,
      approved_hours: 0,
      pending_hours: 0,
      rejected_hours: 0,
    });
    vi.mocked(leaveService.getRequests).mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    } as never);
    vi.mocked(leaveService.getUserBalanceSummary).mockResolvedValue({
      user_id: 1,
      username: "u",
      full_name: "U",
      year: 2026,
      vacation: {
        carry_over: null,
        current_year: null,
        total_available: 17,
        total_used: 3,
        total_pending: 0,
      },
    } as never);
    vi.mocked(dashboardService.getHRStats).mockResolvedValue({} as never);

    const queryClient = new QueryClient();
    const { result } = renderHook(
      () =>
        useDashboardData({
          userId: 1,
          isAdmin: false,
          isHR: false,
          selectedDashboard: "employee",
        }),
      { wrapper: createWrapper(queryClient) }
    );

    await waitFor(() => expect(result.current.vacationBalanceDays).toBe(17));
  });

  it("vacationBalanceDays and leaveAvailableDays use live_accrued_balance plus carry-over when current_year is present", async () => {
    vi.mocked(overtimeService.getLogs).mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    } as never);
    vi.mocked(overtimeService.getSummary).mockResolvedValue({
      total_hours: 0,
      total_entries: 0,
      approved_hours: 0,
      pending_hours: 0,
      rejected_hours: 0,
    });
    vi.mocked(standbyService.getLogs).mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    } as never);
    vi.mocked(standbyService.getSummary).mockResolvedValue({
      total_hours: 0,
      total_entries: 0,
      approved_hours: 0,
      pending_hours: 0,
      rejected_hours: 0,
    });
    vi.mocked(leaveService.getRequests).mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    } as never);
    vi.mocked(leaveService.getUserBalanceSummary).mockResolvedValue({
      user_id: 1,
      username: "u",
      full_name: "U",
      year: 2026,
      vacation: {
        carry_over: {
          id: 1,
          total_days: 2,
          used_days: 0,
          pending_days: 0,
          available_days: 2,
          effective_available_days: 2,
        },
        current_year: {
          id: 2,
          total_days: 20,
          used_days: 12,
          pending_days: 0,
          available_days: 8,
          effective_available_days: 8,
          monthly_accrued_days: 18,
          yearly_entitlement: 20,
          live_accrued_balance: 6,
        },
        total_available: 10,
        total_used: 12,
        total_pending: 0,
      },
    } as never);
    vi.mocked(dashboardService.getHRStats).mockResolvedValue({} as never);

    const queryClient = new QueryClient();
    const { result } = renderHook(
      () =>
        useDashboardData({
          userId: 1,
          isAdmin: false,
          isHR: false,
          selectedDashboard: "employee",
        }),
      { wrapper: createWrapper(queryClient) }
    );

    await waitFor(() => expect(result.current.vacationBalanceDays).toBe(8));
    expect(result.current.leaveAvailableDays).toBe(8);
  });

  it("weekOvertimeLogs/weekStandbyLogs come from a dedicated date-ranged query, not the page_size-capped recent list", async () => {
    // The "recent activity" list is capped at page_size 5 and would silently
    // undercount a week with more logs than that. The weekly hours chart
    // must read from a separate, larger date-ranged fetch instead.
    vi.mocked(overtimeService.getLogs).mockImplementation(
      (params) =>
        Promise.resolve(
          params?.page_size === 100
            ? {
                count: 6,
                next: null,
                previous: null,
                results: [
                  ...Array.from({ length: 6 }, (_, i) => ({
                    date: "2026-09-14",
                    hours: i + 1,
                    status: i % 2 ? "pending" : "approved",
                  })),
                  // Never worked time, so it is not in the week's hours.
                  { date: "2026-09-14", hours: 8, status: "rejected" },
                ],
              }
            : { count: 6, next: null, previous: null, results: [{ date: "2026-09-14", hours: 1 }] }
        ) as never
    );
    vi.mocked(overtimeService.getSummary).mockResolvedValue({
      total_hours: 21,
      total_entries: 6,
      approved_hours: 21,
      pending_hours: 0,
      rejected_hours: 0,
    });
    vi.mocked(standbyService.getLogs).mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    } as never);
    vi.mocked(standbyService.getSummary).mockResolvedValue({
      total_hours: 0,
      total_entries: 0,
      approved_hours: 0,
      pending_hours: 0,
      rejected_hours: 0,
    });
    vi.mocked(leaveService.getRequests).mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    } as never);
    vi.mocked(leaveService.getUserBalanceSummary).mockResolvedValue({} as never);
    vi.mocked(dashboardService.getHRStats).mockResolvedValue({} as never);

    const queryClient = new QueryClient();
    const { result } = renderHook(
      () =>
        useDashboardData({
          userId: 1,
          isAdmin: false,
          isHR: false,
          selectedDashboard: "employee",
        }),
      { wrapper: createWrapper(queryClient) }
    );

    await waitFor(() => expect(result.current.weekOvertimeLogs).toHaveLength(6));
  });

  it("does not fire the weekly date-ranged queries on non-personal dashboards", async () => {
    vi.mocked(overtimeService.getLogs).mockClear();
    vi.mocked(standbyService.getLogs).mockClear();
    vi.mocked(overtimeService.getLogs).mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    } as never);
    vi.mocked(overtimeService.getSummary).mockResolvedValue({
      total_hours: 0,
      total_entries: 0,
      approved_hours: 0,
      pending_hours: 0,
      rejected_hours: 0,
    });
    vi.mocked(standbyService.getLogs).mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    } as never);
    vi.mocked(standbyService.getSummary).mockResolvedValue({
      total_hours: 0,
      total_entries: 0,
      approved_hours: 0,
      pending_hours: 0,
      rejected_hours: 0,
    });
    vi.mocked(leaveService.getRequests).mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    } as never);
    vi.mocked(leaveService.getUserBalanceSummary).mockResolvedValue({} as never);
    vi.mocked(dashboardService.getHRStats).mockResolvedValue({} as never);

    const queryClient = new QueryClient();
    renderHook(
      () =>
        useDashboardData({
          userId: 1,
          isAdmin: false,
          isHR: true,
          selectedDashboard: "hr",
        }),
      { wrapper: createWrapper(queryClient) }
    );

    // Let any would-be queries settle, then assert the weekly fetch never ran.
    await new Promise((resolve) => setTimeout(resolve, 50));
    const weeklyCalls = vi
      .mocked(overtimeService.getLogs)
      .mock.calls.filter((args) => (args[0] as { page_size?: number })?.page_size === 100);
    expect(weeklyCalls).toHaveLength(0);
  });

  it("shifts the weekly window back a full week per weekOffset with real ranges", async () => {
    vi.mocked(overtimeService.getLogs).mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    } as never);
    vi.mocked(overtimeService.getSummary).mockResolvedValue({
      total_hours: 0,
      total_entries: 0,
      approved_hours: 0,
      pending_hours: 0,
      rejected_hours: 0,
    });
    vi.mocked(standbyService.getLogs).mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    } as never);
    vi.mocked(standbyService.getSummary).mockResolvedValue({
      total_hours: 0,
      total_entries: 0,
      approved_hours: 0,
      pending_hours: 0,
      rejected_hours: 0,
    });
    vi.mocked(leaveService.getRequests).mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    } as never);
    vi.mocked(leaveService.getUserBalanceSummary).mockResolvedValue({
      user_id: 1,
      username: "u",
      full_name: "U",
      year: 2026,
      vacation: {
        carry_over: null,
        current_year: null,
        total_available: 9,
        total_used: 11,
        total_pending: 0,
      },
    } as never);
    vi.mocked(dashboardService.getHRStats).mockResolvedValue({} as never);

    const queryClient = new QueryClient();
    const { result } = renderHook(
      () =>
        useDashboardData({
          userId: 1,
          isAdmin: false,
          isHR: false,
          selectedDashboard: "employee",
          weekOffset: 1,
        }),
      { wrapper: createWrapper(queryClient) }
    );

    await waitFor(() => expect(result.current.weekReferenceDate).toBeDefined());
    // The balance summary resolves on its own query — wait for it too.
    await waitFor(() => expect(result.current.leaveUsedDays).toBe(11));
    // Local-date formatting, mirroring the hook (UTC slicing would flake
    // across midnight in non-UTC timezones).
    const toLocalISO = (date: Date) =>
      `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    const end = new Date();
    end.setDate(end.getDate() - 7);
    const start = new Date(end);
    start.setDate(start.getDate() - 6);
    const weeklyCall = vi
      .mocked(overtimeService.getLogs)
      .mock.calls.find((args) => (args[0] as { page_size?: number })?.page_size === 100);
    expect(weeklyCall?.[0]).toMatchObject({
      date_from: toLocalISO(start),
      date_to: toLocalISO(end),
    });
    expect(result.current.weekReferenceDate).toBe(toLocalISO(end));
    expect(result.current.leaveAvailableDays).toBe(9);
  });

  it("never requests overtime, standby or leave while on non-employee dashboards (hbpr, team_leader, admin)", async () => {
    // Only the personal employee dashboard renders self-service overtime/standby/leave
    // widgets; HBPR/TL/Admin views must not fire 6 wasted requests (and HBPR is 403'd).
    for (const selectedDashboard of ["hbpr", "team_leader", "admin"] as const) {
      vi.mocked(overtimeService.getLogs).mockClear();
      vi.mocked(overtimeService.getSummary).mockClear();
      vi.mocked(standbyService.getLogs).mockClear();
      vi.mocked(standbyService.getSummary).mockClear();
      vi.mocked(leaveService.getRequests).mockClear();
      vi.mocked(leaveService.getUserBalanceSummary).mockClear();

      const { result } = renderHook(
        () =>
          useDashboardData({
            userId: 1,
            isAdmin: selectedDashboard === "admin",
            isHR: false,
            selectedDashboard,
          }),
        { wrapper: createWrapper(new QueryClient()) }
      );

      // Let any would-be queries settle, then assert none of them ran.
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(result.current).toBeDefined();
      expect(overtimeService.getLogs).not.toHaveBeenCalled();
      expect(overtimeService.getSummary).not.toHaveBeenCalled();
      expect(standbyService.getLogs).not.toHaveBeenCalled();
      expect(standbyService.getSummary).not.toHaveBeenCalled();
      expect(leaveService.getRequests).not.toHaveBeenCalled();
      expect(leaveService.getUserBalanceSummary).not.toHaveBeenCalled();
    }
  });

  it("hr dashboard reads the org aggregate, never the personal list endpoints", async () => {
    // Pure HR is refused the personal overtime/standby APIs (HrOnlyBlockedMixin)
    // and multi-role HR gets own-scope rows there — the HR dashboard's org data
    // comes from the dedicated hr_overview widget endpoint instead.
    for (const fn of [
      overtimeService.getLogs,
      overtimeService.getSummary,
      standbyService.getLogs,
      standbyService.getSummary,
      leaveService.getRequests,
      dashboardService.getHROverview,
    ]) {
      vi.mocked(fn).mockClear();
    }
    vi.mocked(dashboardService.getHROverview).mockResolvedValue({
      stats: { pending_overtime: 9, pending_standby: 3, pending_leaves: 2, avg_overtime_hours: 99 },
      month_avg_overtime_hours: 1.5,
      status_counts: { pending: 14, approved: 40, rejected: 1 },
      monthly_hours: [{ month: "2026-10", label: "Oct", overtime: 12, standby: 4 }],
      recent_overtime: [
        { id: 1, user_name: "Al", hours: 2, date: "2026-10-01", status: "approved" },
      ],
      recent_standby: [],
      pending_leave: [],
      pending_leave_total: 0,
    } as never);

    const { result } = renderHook(
      () =>
        useDashboardData({
          userId: 1,
          isAdmin: false,
          isHR: true,
          isHROnly: true,
          selectedDashboard: "hr",
        }),
      { wrapper: createWrapper(new QueryClient()) }
    );

    await waitFor(() => expect(result.current.statusBars[0].value).toBe(14));
    expect(result.current.statusBars[1].value).toBe(40);
    expect(result.current.monthlyData).toEqual([
      { day: "Oct", month: "2026-10", overtime: 12, standby: 4 },
    ]);
    expect(result.current.recentOvertimeTable[0].user).toBe("Al");
    // A date-only string is a local calendar day, never UTC midnight shifted a day back.
    expect(result.current.recentOvertimeTable[0].date).toBe("01/10/2026");
    // The tile shows this month's average, not the lifetime figure from stats.
    expect(result.current.hrStats?.avg_overtime_hours).toBe(1.5);
    expect(overtimeService.getLogs).not.toHaveBeenCalled();
    expect(overtimeService.getSummary).not.toHaveBeenCalled();
    expect(standbyService.getLogs).not.toHaveBeenCalled();
    expect(standbyService.getSummary).not.toHaveBeenCalled();
    expect(leaveService.getRequests).not.toHaveBeenCalled();
  });

  it("asks for the latest rows regardless of month, so the 1st of a month is not empty", async () => {
    // The list endpoint defaults to the current business month. A dashboard
    // "recent" list that inherits that default sat empty on the 1st of every
    // month until someone logged something new.
    for (const fn of [overtimeService.getLogs, standbyService.getLogs]) {
      vi.mocked(fn).mockClear();
      vi.mocked(fn).mockResolvedValue({
        count: 0,
        next: null,
        previous: null,
        results: [],
      } as never);
    }
    vi.mocked(leaveService.getRequests).mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    } as never);
    vi.mocked(leaveService.getUserBalanceSummary).mockResolvedValue({} as never);

    renderHook(
      () =>
        useDashboardData({
          userId: 1,
          isAdmin: false,
          isHR: false,
          selectedDashboard: "employee",
        }),
      { wrapper: createWrapper(new QueryClient()) }
    );

    await waitFor(() => expect(overtimeService.getLogs).toHaveBeenCalled());
    await waitFor(() => expect(standbyService.getLogs).toHaveBeenCalled());
    expect(vi.mocked(overtimeService.getLogs).mock.calls[0][0]).toMatchObject({
      ignore_date_filter: "true",
    });
    expect(vi.mocked(standbyService.getLogs).mock.calls[0][0]).toMatchObject({
      ignore_date_filter: "true",
    });
  });

  it("shows the nearest upcoming leave even when many later or refused requests sort first", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-16T09:00:00Z"));
    // Like the server: newest start first, cut to the requested page size.
    const later = [1, 2, 3, 4, 5].map((n) => ({
      id: n,
      start_date: `2027-03-0${n}`,
      end_date: `2027-03-0${n}`,
      status: n === 5 ? "rejected" : "approved",
    }));
    const rows = [
      ...later,
      { id: 9, start_date: "2026-12-21", end_date: "2026-12-22", status: "approved" },
    ];
    vi.mocked(leaveService.getRequests).mockImplementation((async (p?: { page_size?: number }) => ({
      count: rows.length,
      next: null,
      previous: null,
      results: [...rows]
        .sort((a, b) => b.start_date.localeCompare(a.start_date))
        .slice(0, p?.page_size ?? 50),
    })) as never);

    const { result } = renderHook(
      () => {
        const data = useDashboardData({
          userId: 7,
          isAdmin: false,
          isHR: false,
          selectedDashboard: "employee",
        });
        return usePersonalDashboardItems({ ...data, recentActivity: data.recentActivity });
      },
      { wrapper: createWrapper(new QueryClient()) }
    );

    await waitFor(() => expect(result.current.upcomingLeaves[0]?.id).toBe(9));
    vi.useRealTimers();
  });

  it("asks only for the viewer's own leave, whatever wider rows their role may read", async () => {
    vi.mocked(leaveService.getRequests).mockClear();
    vi.mocked(leaveService.getRequests).mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    } as never);

    renderHook(
      () =>
        useDashboardData({
          userId: 7,
          isAdmin: true,
          isHR: true,
          selectedDashboard: "employee",
        }),
      { wrapper: createWrapper(new QueryClient()) }
    );

    await waitFor(() => expect(leaveService.getRequests).toHaveBeenCalled());
    expect(leaveService.getRequests).toHaveBeenCalledWith(expect.objectContaining({ user: 7 }));
  });

  it("asks only for the viewer's own overtime and standby", async () => {
    const empty = { count: 0, next: null, previous: null, results: [] } as never;
    const spies = [
      vi.mocked(overtimeService.getLogs),
      vi.mocked(standbyService.getLogs),
      vi.mocked(overtimeService.getSummary),
      vi.mocked(standbyService.getSummary),
    ];
    spies.forEach((spy) => spy.mockClear().mockResolvedValue(empty));
    vi.mocked(leaveService.getRequests).mockResolvedValue(empty);
    vi.mocked(leaveService.getUserBalanceSummary).mockResolvedValue({} as never);

    const queryClient = new QueryClient();
    renderHook(
      () =>
        useDashboardData({ userId: 7, isAdmin: true, isHR: false, selectedDashboard: "employee" }),
      { wrapper: createWrapper(queryClient) }
    );

    // Recent list and weekly chart for both, plus one summary each.
    await waitFor(() => expect(spies.map((s) => s.mock.calls.length)).toEqual([2, 2, 1, 1]));
    spies
      .flatMap((s) => s.mock.calls)
      .forEach(([params]) => expect(params).toMatchObject({ user: 7 }));
    // The overtime page caches its own, unfiltered summary under ["overtime", id, "summary"].
    expect(queryClient.getQueryData(["overtime", 7, "summary"])).toBeUndefined();
  });
});

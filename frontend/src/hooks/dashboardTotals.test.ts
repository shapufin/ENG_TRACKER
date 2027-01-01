import { it, expect, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import { useDashboardData } from "./useDashboardData";
import { overtimeService } from "@/services/overtimeService";
import { standbyService } from "@/services/standbyService";
import { leaveService } from "@/services/leaveService";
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

it("marks totals unavailable after aggregate requests fail", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const failure = new Error("unavailable");
  vi.mocked(overtimeService.getLogs).mockResolvedValue({ results: [] } as never);
  vi.mocked(standbyService.getLogs).mockResolvedValue({
    results: Array(5).fill({ hours: 1 }),
    count: 20,
  } as never);
  vi.mocked(leaveService.getRequests).mockResolvedValue({
    results: [
      {
        id: 1,
        status: "approved",
        days_requested: 3,
        start_date: "2027-06-09",
        end_date: "2027-06-11",
        request_type: "vacation",
      },
    ],
  } as never);
  for (const fn of [
    overtimeService.getSummary,
    standbyService.getSummary,
    leaveService.getUserBalanceSummary,
  ])
    vi.mocked(fn).mockRejectedValue(failure);
  const { result } = renderHook(
    () =>
      useDashboardData({ userId: 1, isAdmin: false, isHR: false, selectedDashboard: "employee" }),
    { wrapper: createWrapper(client) }
  );
  await waitFor(() =>
    expect(
      client.getQueryCache().findAll({ predicate: (q) => q.state.status === "error" })
    ).toHaveLength(3)
  );
  await waitFor(() => expect(result.current.vacationBalanceDays).toBeNull());
  expect(result.current.personalStandbyHours).toBeNull();
  expect(result.current.leaveAvailableDays).toBeNull();
  expect(result.current.totalsError).toBe(true);
  vi.mocked(standbyService.getSummary).mockResolvedValue({ total_hours: 0 } as never);
  await result.current.retryTotals();
  await waitFor(() => expect(result.current.personalStandbyHours).toBe(0));
  expect(result.current.personalOvertimeHours).toBeNull();
});

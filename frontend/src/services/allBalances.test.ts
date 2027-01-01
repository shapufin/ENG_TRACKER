import { it, expect, vi } from "vitest";
import api from "@/lib/api";
import { leaveService } from "@/services/leaveService";
import { computeBalanceTotals } from "@/pages/admin/hooks/leaveBalanceFilters";
it("counts all balances on a paginated response", async () => {
  const get = vi
    .spyOn(api, "get")
    .mockResolvedValueOnce({
      data: { count: 1001, next: "?page=2", results: Array(1000).fill({ total_days: "20.0" }) },
    })
    .mockResolvedValueOnce({
      data: { count: 1001, next: null, results: [{ total_days: "20.0" }] },
    });
  const rows = await leaveService.getAllBalances();
  expect(get).toHaveBeenCalledTimes(2);
  expect(computeBalanceTotals(rows, new Date()).allocated).toBe(20020);
});

it("rejects an incomplete roster when the second page fails", async () => {
  vi.spyOn(api, "get")
    .mockResolvedValueOnce({ data: { count: 2, next: "?page=2", results: [{ id: 1 }] } })
    .mockRejectedValueOnce(new Error("unavailable"));
  await expect(leaveService.getAllBalances()).rejects.toThrow("unavailable");
});

it("loads every HR report page with windowed days and the same filters", async () => {
  const get = vi
    .spyOn(api, "get")
    .mockResolvedValueOnce({
      data: {
        count: 2,
        next: "?page=2",
        results: [{ id: 1, days_requested: 7, days_in_window: 0 }],
      },
    })
    .mockResolvedValueOnce({
      data: { count: 2, next: null, results: [{ id: 2, days_requested: 2 }] },
    });
  const report = await leaveService.getReportRequests({ team_ids: "3", workspace_ids: "4" });
  expect(report.results.map((r) => r.days_requested)).toEqual([0, 2]);
  expect(get).toHaveBeenLastCalledWith("/leave-management/requests/admin_requests/", {
    params: expect.objectContaining({ report: "true", page: 2, team_ids: "3", workspace_ids: "4" }),
  });
});

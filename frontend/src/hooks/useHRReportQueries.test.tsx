import { describe, it, expect, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import { useHRReportQueries } from "./useHRReportQueries";
import * as reportService from "@/services/reportService";
import * as leaveService from "@/services/leaveService";

vi.mock("@/services/reportService", () => ({
  reportService: {
    getSummary: vi.fn(),
    getDetailed: vi.fn(),
    getInsights: vi.fn(),
    getTopTeamLeaders: vi.fn(),
  },
}));

vi.mock("@/services/leaveService", () => ({
  leaveService: { getReportRequests: vi.fn() },
}));

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    {children}
  </QueryClientProvider>
);

describe("useHRReportQueries", () => {
  it("builds filter params and exposes refetchAll", async () => {
    vi.mocked(reportService.reportService.getSummary).mockResolvedValue({} as any);
    vi.mocked(reportService.reportService.getDetailed).mockResolvedValue({} as any);
    vi.mocked(reportService.reportService.getInsights).mockResolvedValue({} as any);
    vi.mocked(reportService.reportService.getTopTeamLeaders).mockResolvedValue({} as any);
    vi.mocked(leaveService.leaveService.getReportRequests).mockResolvedValue({} as any);

    const { result } = renderHook(
      () =>
        useHRReportQueries({
          start: "2024-01-01",
          end: "2024-01-31",
          selectedItalianTL: "1",
          selectedAlbanianTL: "none",
          selectedTeam: "2",
          selectedWorkspace: "3",
        }),
      { wrapper }
    );

    vi.mocked(reportService.reportService.getDetailed).mockRejectedValueOnce(new Error("offline"));
    vi.mocked(reportService.reportService.getInsights).mockRejectedValueOnce(new Error("offline"));
    await result.current.refetchAll();
    await waitFor(() => expect(result.current.failedSections).toEqual(["Insights"]));
    expect(result.current.detailedError).toBe(true);
    await result.current.refetchAll();
    await waitFor(() => expect(result.current.failedSections).toEqual([]));
    expect(result.current.detailedError).toBe(false);
    expect(reportService.reportService.getSummary).not.toHaveBeenCalled();
    expect(reportService.reportService.getDetailed).toHaveBeenCalled();
    expect(leaveService.leaveService.getReportRequests).toHaveBeenCalledWith(
      expect.objectContaining({ team_ids: "2", workspace_ids: "3", albanian_tl_id: undefined })
    );
  });

  it("uses all filter values as undefined when all selected", async () => {
    const { result } = renderHook(
      () =>
        useHRReportQueries({
          start: "2024-01-01",
          end: "2024-01-31",
          selectedItalianTL: "all",
          selectedAlbanianTL: "all",
          selectedTeam: "all",
          selectedWorkspace: "all",
        }),
      { wrapper }
    );
    expect(result.current.detailedData).toBeUndefined();
    await result.current.refetchAll();
    expect(reportService.reportService.getInsights).toHaveBeenCalledWith({
      start_date: "2024-01-01",
      end_date: "2024-01-31",
      italian_tl_id: undefined,
      albanian_tl_id: undefined,
      team_ids: undefined,
      workspace_ids: undefined,
    });
  });

  it("skips refetching fresh cached queries when force is false, but refetches when forced", async () => {
    vi.clearAllMocks();
    vi.mocked(reportService.reportService.getSummary).mockResolvedValue({ ok: 1 } as any);
    vi.mocked(reportService.reportService.getDetailed).mockResolvedValue({ ok: 1 } as any);
    vi.mocked(reportService.reportService.getInsights).mockResolvedValue({ ok: 1 } as any);
    vi.mocked(reportService.reportService.getTopTeamLeaders).mockResolvedValue([] as any);
    vi.mocked(leaveService.leaveService.getReportRequests).mockResolvedValue({
      results: [],
    } as any);

    const { result } = renderHook(
      () =>
        useHRReportQueries({
          start: "2024-01-01",
          end: "2024-01-31",
          selectedItalianTL: "all",
          selectedAlbanianTL: "all",
          selectedTeam: "all",
          selectedWorkspace: "all",
        }),
      { wrapper }
    );

    // First load with force: false still fetches because data is undefined.
    await result.current.refetchAll({ force: false });
    await waitFor(() => expect(result.current.detailedData).toEqual({ ok: 1 }));
    await waitFor(() => expect(result.current.insightsData).toEqual({ ok: 1 }));
    expect(reportService.reportService.getDetailed).toHaveBeenCalledTimes(2);
    expect(reportService.reportService.getInsights).toHaveBeenCalledTimes(1);

    // Revisiting within staleTime with force: false serves cache with zero API calls.
    await result.current.refetchAll({ force: false });
    expect(reportService.reportService.getDetailed).toHaveBeenCalledTimes(2);
    expect(reportService.reportService.getInsights).toHaveBeenCalledTimes(1);

    // Explicit Generate (default force: true) refetches even while fresh.
    await result.current.refetchAll();
    expect(reportService.reportService.getDetailed).toHaveBeenCalledTimes(4);
    expect(reportService.reportService.getInsights).toHaveBeenCalledTimes(2);
  });
});

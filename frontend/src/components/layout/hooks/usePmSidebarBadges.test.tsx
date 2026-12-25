import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { pmWorkspaceService } from "@/services/pmWorkspaceService";
import { usePmSidebarBadges } from "./usePmSidebarBadges";

vi.mock("@/services/pmWorkspaceService", () => ({
  pmWorkspaceService: { getLineManagers: vi.fn(), getLeaveWindow: vi.fn() },
}));

describe("PM sidebar badges", () => {
  beforeEach(() => vi.resetAllMocks());

  it("counts each person with approved leave once on the business date", async () => {
    vi.mocked(pmWorkspaceService.getLineManagers).mockResolvedValue({
      business_today: "2026-12-15",
      results: [{ pending_leave_count: 2, away_today: 2, on_leave_today: false }],
    } as never);
    vi.mocked(pmWorkspaceService.getLeaveWindow).mockResolvedValue({
      results: [
        { user_id: 7, status: "approved", is_line_manager: false },
        { user_id: 7, status: "approved", is_line_manager: false },
        { user_id: 8, status: "pending", is_line_manager: false },
        { user_id: 9, status: "approved", is_line_manager: true },
      ],
    } as never);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => usePmSidebarBadges(true), { wrapper });
    await waitFor(() => expect(result.current.awayTodayCount).toBe(1));
    expect(result.current.pendingDecisionsCount).toBe(2);
    expect(pmWorkspaceService.getLeaveWindow).toHaveBeenCalledWith({
      from: "2026-12-15",
      to: "2026-12-15",
    });
  });
});

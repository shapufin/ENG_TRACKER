import { describe, expect, it, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { useTicketKPITeamPage } from "./useTicketKPITeamPage";

const service = vi.hoisted(() => ({
  getTeamSummary: vi.fn().mockResolvedValue({ data: { total_tickets: 0 } }),
  getTeamTrend: vi.fn().mockResolvedValue([]),
  getTeamYearlySummary: vi.fn().mockResolvedValue({ data: {} }),
}));
vi.mock("../../services/ticketKPIService", () => ({ ticketKPIService: service }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ user: null }) }));
const isTeamLeader = vi.hoisted(() => ({ value: false }));
vi.mock("@/context/PermissionContext", () => ({
  usePermissions: () => ({ isTeamLeader: isTeamLeader.value }),
}));

const renderAt = (url: string) =>
  renderHook(() => useTicketKPITeamPage(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={[url]}>{children}</MemoryRouter>
      </QueryClientProvider>
    ),
  });

describe("useTicketKPITeamPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isTeamLeader.value = false;
  });

  it("passes line_manager_id to every team read", async () => {
    const { result } = renderAt("/ticket-kpi/team?line_manager_id=7");
    await waitFor(() => expect(service.getTeamTrend).toHaveBeenCalled());
    expect(service.getTeamSummary).toHaveBeenCalledWith(result.current.selectedMonth, 7);
    expect(service.getTeamTrend).toHaveBeenCalledWith(6, result.current.selectedMonth, 7);
    result.current.setActiveTab("yearly");
    await waitFor(() =>
      expect(service.getTeamYearlySummary).toHaveBeenCalledWith(result.current.selectedYear, 7)
    );
  });

  it("reads nothing for a non-leader without the parameter", () => {
    const { result } = renderAt("/ticket-kpi/team");
    expect(result.current.lineManagerId).toBeUndefined();
    expect(service.getTeamSummary).not.toHaveBeenCalled();
  });
});

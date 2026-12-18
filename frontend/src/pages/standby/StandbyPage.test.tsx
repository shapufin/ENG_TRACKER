import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StandbyPage } from "./StandbyPage";
import { standbyService } from "@/services/standbyService";
import { toast } from "sonner";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

const mockApproveMutate = vi.fn();
const mockRefetchStandbyData = vi.fn().mockResolvedValue(undefined);

vi.mock("@/services/standbyService", () => ({
  standbyService: {
    bulkApprove: vi
      .fn()
      .mockResolvedValue({ approved_count: 1, failed_ids: [41], total_requested: 2 }),
    bulkReject: vi.fn().mockResolvedValue({}),
    bulkDelete: vi.fn().mockResolvedValue({}),
    downloadAllLogs: vi.fn().mockResolvedValue([]),
    exportCsv: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock("@/hooks/useStandbyQueries", () => ({
  useStandbyQueries: () => ({
    logs: [
      {
        id: 41,
        user: 1,
        user_name: "enri",
        user_full_name: "Enri Demnushi",
        date: "2026-11-15",
        start_time: "00:00",
        end_time: "08:00",
        hours: 8,
        status: "pending",
        description: "Night standby",
        is_carried_over: false,
      },
      {
        id: 42,
        user: 1,
        user_name: "enri",
        user_full_name: "Enri Demnushi",
        date: "2026-11-15",
        start_time: "08:00",
        end_time: "16:00",
        hours: 8,
        status: "approved",
        description: "Day standby",
        is_carried_over: false,
      },
    ],
    users: { results: [] },
    clients: [],
    isLoading: false,
    createMutation: { mutate: vi.fn(), isPending: false },
    updateMutation: { mutate: vi.fn(), isPending: false },
    deleteMutation: { mutate: vi.fn(), isPending: false },
    fullDayMutation: { mutate: vi.fn(), isPending: false },
    approveMutation: { mutate: mockApproveMutate, isPending: false },
    rejectMutation: { mutate: vi.fn(), isPending: false },
    createWeeklyMutation: { mutate: vi.fn(), isPending: false },
    refetchStandbyData: mockRefetchStandbyData,
    logsQueryKey: ["standby", "logs"],
    dateParams: {},
  }),
}));

vi.mock("@/pages/hours_logs/components/useHoursLogPageContext", () => ({
  useHoursLogPageContext: () => ({
    userId: 1,
    canApprove: true,
    isAdmin: false,
    isSuperuser: false,
    canViewTeamData: false,
    queryClient: new QueryClient(),
  }),
}));

describe("StandbyPage grouped and filtered actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const renderPage = () => {
    const qc = new QueryClient();
    return render(
      <QueryClientProvider client={qc}>
        <StandbyPage />
      </QueryClientProvider>
    );
  };

  it("targets only pending IDs on unfiltered day Approve and hides day actions when filtered", () => {
    renderPage();

    // Unfiltered multi-block day shows Approve day and targets only pending ID [41]
    const approveDayBtn = screen.getByRole("button", { name: /approve day/i });
    fireEvent.click(approveDayBtn);
    expect(standbyService.bulkApprove).toHaveBeenCalledWith([41]);

    // Filter to Pending via KPI strip -> record 42 is hidden -> group collapses to singleton 41 -> no "Approve day"
    fireEvent.click(screen.getByRole("button", { name: /pending review/i }));
    expect(screen.queryByRole("button", { name: /approve day/i })).not.toBeInTheDocument();

    // Leaf approve targets exact segment ID 41
    fireEvent.click(screen.getByRole("button", { name: "Approve 41" }));
    expect(mockApproveMutate).toHaveBeenCalledWith(41);
  });

  it("announces partial success from a grouped day action", async () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: /approve day/i }));
    await vi.waitFor(() =>
      expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining("1 failed"))
    );
  });
});

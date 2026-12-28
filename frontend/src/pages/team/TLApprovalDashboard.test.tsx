import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userService } from "@/services/userService";
import { TLApprovalDashboard } from "./TLApprovalDashboard";

const empty = { data: [], isLoading: false, error: null, refetch: vi.fn() };

vi.mock("@/context/PermissionContext", () => ({
  usePermissions: () => ({ canManageTeam: true }),
}));
vi.mock("@/services/userService", () => ({
  userService: { getApprovalPeriodStatus: vi.fn(), finalizeApprovalPeriod: vi.fn() },
}));
vi.mock("@/hooks/useTeamPendingQueries", () => ({
  useTeamPendingQueries: () => ({ overtime: empty, standby: empty, leave: empty }),
}));
vi.mock("@/hooks/usePendingMonths", () => ({
  usePendingMonths: () => ({
    overtime: [{ month: "2025-11-01", count: 1 }],
    standby: [],
    leave: [],
  }),
}));
vi.mock("@/hooks/useApprovalMutations", () => ({
  useApprovalMutations: () => ({ approveMutation: {}, rejectMutation: {} }),
}));
vi.mock("./hooks/useTLBulkMutations", () => ({
  useTLBulkMutations: () => ({ bulkApproveMutation: {}, bulkRejectMutation: {} }),
}));
vi.mock("@/hooks/useInvalidateVacationData", () => ({
  useInvalidateVacationData: () => vi.fn(),
}));
vi.mock("./hooks/useTLApprovalColumns", () => ({
  useTLApprovalColumns: () => ({ overtimeColumns: [], standbyColumns: [], leaveColumns: [] }),
}));
vi.mock("./components/TLApprovalTabs", () => ({ TLApprovalTabs: () => null }));
vi.mock("./components/TLApprovalDateFilters", () => ({ TLApprovalDateFilters: () => null }));
vi.mock("@/components/team/TLApprovalStats", () => ({ TLApprovalStats: () => null }));

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <TLApprovalDashboard />
      </MemoryRouter>
    </QueryClientProvider>
  );

const openPicker = () =>
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Filter by month" }), {
    key: "ArrowDown",
  });
const month = (year: number, index: number) =>
  new Date(year, index, 1).toLocaleDateString(undefined, { year: "numeric", month: "long" });

describe("approvals month picker", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    Element.prototype.scrollIntoView = vi.fn();
    vi.mocked(userService.getApprovalPeriodStatus).mockResolvedValue({ status: "open" } as never);
  });
  afterEach(() => vi.useRealTimers());

  it("test_december_can_select_previous_year_pending_month", async () => {
    vi.setSystemTime(new Date("2026-12-15T09:00:00Z"));
    show();
    openPicker();
    fireEvent.click(await screen.findByRole("option", { name: month(2025, 10) }));
    await waitFor(() =>
      expect(userService.getApprovalPeriodStatus).toHaveBeenLastCalledWith("2025-11-01")
    );
    expect(screen.getByRole("button", { name: `Finalize ${month(2025, 10)}` })).toBeInTheDocument();
  });

  it("starts on the business month and steps back a year", async () => {
    // 00:30 on New Year's Day in Tirane, still December for the browser's clock in UTC.
    vi.setSystemTime(new Date("2026-12-31T23:30:00Z"));
    show();
    await waitFor(() =>
      expect(userService.getApprovalPeriodStatus).toHaveBeenLastCalledWith("2027-01-01")
    );
    expect(screen.getByRole("button", { name: "Next year" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Previous year" }));
    await waitFor(() =>
      expect(userService.getApprovalPeriodStatus).toHaveBeenLastCalledWith("2026-01-01")
    );
    openPicker();
    expect(await screen.findByRole("option", { name: month(2026, 11) })).toBeInTheDocument();
  });
});

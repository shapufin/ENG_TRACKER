import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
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
    overtime: [
      { month: "2025-11-01", count: 1 },
      { month: "2027-01-01", count: 1 },
    ],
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

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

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

describe("finalizing an approval period", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    Element.prototype.scrollIntoView = vi.fn();
    vi.mocked(userService.getApprovalPeriodStatus).mockResolvedValue({ status: "open" } as never);
  });
  afterEach(() => vi.useRealTimers());

  const finalizeButton = async (label: string) => {
    const button = await screen.findByRole("button", { name: `Finalize ${label}` });
    await waitFor(() => expect(userService.getApprovalPeriodStatus).toHaveBeenCalled());
    return button;
  };

  it("is not offered for a month that has not started", async () => {
    vi.setSystemTime(new Date("2026-12-15T09:00:00Z"));
    show();
    openPicker();
    fireEvent.click(await screen.findByRole("option", { name: month(2027, 0) }));
    await waitFor(() =>
      expect(userService.getApprovalPeriodStatus).toHaveBeenLastCalledWith("2027-01-01")
    );
    await screen.findByText("Month finalization deadline");
    expect(await finalizeButton(month(2027, 0))).toBeDisabled();
    expect(await finalizeButton(month(2027, 0))).toHaveAccessibleDescription(/has not started/);
  });

  it("opens with the business month, before the browser's UTC clock gets there", async () => {
    // 00:30 on 1 January in Tirane.
    vi.setSystemTime(new Date("2026-12-31T23:30:00Z"));
    show();
    await waitFor(async () => expect(await finalizeButton(month(2027, 0))).toBeEnabled());
  });

  it("warns that closing the running month cannot be undone", async () => {
    vi.setSystemTime(new Date("2026-12-15T09:00:00Z"));
    show();
    await waitFor(async () => expect(await finalizeButton(month(2026, 11))).toBeEnabled());
    fireEvent.click(await finalizeButton(month(2026, 11)));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("This month is still running.");
    expect(dialog).toHaveTextContent("This action is irreversible.");
  });

  it("shows the reason the server gives and keeps the dialog open", async () => {
    vi.setSystemTime(new Date("2026-12-15T09:00:00Z"));
    const reason = "January 2027 has not started, so it cannot be finalized yet.";
    vi.mocked(userService.finalizeApprovalPeriod).mockRejectedValue({
      response: { status: 400, data: [reason] },
    });
    show();
    await waitFor(async () => expect(await finalizeButton(month(2026, 11))).toBeEnabled());
    fireEvent.click(await finalizeButton(month(2026, 11)));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: /^Finalize/ }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(reason));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});

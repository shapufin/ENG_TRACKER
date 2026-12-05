import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { UserLeaveRequestsModal } from "./UserLeaveRequestsModal";
import { leaveService } from "@/services/leaveService";
import type { LeaveRequest } from "@/types";

vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
);

vi.mock("@/services/leaveService", () => ({
  leaveService: {
    getAdminRequests: vi.fn(),
    getAdminUserSummaries: vi.fn(),
  },
}));

const authState = vi.hoisted(() => ({ viewerId: 999 }));

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { id: authState.viewerId, username: "viewer" } }),
}));

const mockRequests: LeaveRequest[] = [
  {
    id: 101,
    user: 42,
    user_name: "xhuliana.sina",
    user_full_name: "Xhuliana Sina",
    team_name: "Engineering Core",
    user_leave_balance: 14,
    request_type: "vacation",
    start_date: "2026-11-26",
    end_date: "2026-11-27",
    days_requested: 2,
    status: "approved",
    reason: "Family gathering",
    approved_by: 1,
    approved_at: "2026-11-02T10:00:00Z",
    rejection_reason: "",
    created_at: "2026-11-01T10:00:00Z",
    updated_at: "2026-11-02T10:00:00Z",
  },
  {
    id: 102,
    user: 42,
    user_name: "xhuliana.sina",
    user_full_name: "Xhuliana Sina",
    team_name: "Engineering Core",
    user_leave_balance: 14,
    request_type: "sick",
    start_date: "2026-12-05",
    end_date: "2026-12-05",
    days_requested: 1,
    status: "pending",
    reason: "Doctor appointment",
    approved_by: null,
    approved_at: null,
    rejection_reason: "",
    created_at: "2026-11-10T10:00:00Z",
    updated_at: "2026-11-10T10:00:00Z",
  },
];

const mockUser = {
  userId: 42,
  userName: "xhuliana.sina",
  userFullName: "Xhuliana Sina",
  teamName: "Engineering Core",
  userLeaveBalance: 14,
};

describe("UserLeaveRequestsModal", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    vi.clearAllMocks();
    authState.viewerId = 999;
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    vi.mocked(leaveService.getAdminRequests).mockResolvedValue({
      results: mockRequests,
      count: 2,
      next: null,
      previous: null,
    });
    vi.mocked(leaveService.getAdminUserSummaries).mockResolvedValue({
      results: [
        {
          user_id: 42,
          user_name: "xhuliana.sina",
          user_full_name: "Xhuliana Sina",
          request_count: 101,
          pending_count: 1,
          approved_count: 100,
          rejected_count: 0,
          vacation_count: 100,
          sick_count: 1,
          recovery_holiday_count: 0,
          approved_vacation_days: 140,
          pending_vacation_days: 0,
          approved_sick_days: 0,
          pending_sick_days: 1,
          approved_recovery_holiday_days: 0,
          pending_recovery_holiday_days: 0,
          vacation_available_balance: 14,
        },
      ],
      count: 1,
      next: null,
      previous: null,
    });
  });

  const renderModal = (props: Partial<React.ComponentProps<typeof UserLeaveRequestsModal>> = {}) =>
    render(
      <QueryClientProvider client={queryClient}>
        <UserLeaveRequestsModal
          user={mockUser}
          open={true}
          onOpenChange={vi.fn()}
          onApprove={vi.fn()}
          onReject={vi.fn()}
          onDelete={vi.fn()}
          canDelete={true}
          {...props}
        />
      </QueryClientProvider>
    );

  it("renders employee identity and all-history summary metrics in header", async () => {
    renderModal();

    expect(screen.getByText("Xhuliana Sina")).toBeInTheDocument();
    expect(screen.getByText("@xhuliana.sina")).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText(/All history/)).toBeInTheDocument();
      expect(screen.getByText("101")).toBeInTheDocument();
      expect(screen.getByText("140")).toBeInTheDocument();
      expect(screen.getByText(/vacation days used/)).toBeInTheDocument();
      expect(screen.getByText("vacation days reserved")).toBeInTheDocument();
      expect(
        screen.getByRole("group", {
          name: "Sick Leave: 0 used, 1 reserved. Recovery Holiday: 0 used, 0 reserved.",
        })
      ).toBeInTheDocument();
      expect(screen.getByText(/1 pending/i)).toBeInTheDocument();
    });
  });

  it("renders single-row range bar with start date, end date, and total days", async () => {
    renderModal();

    await waitFor(() => {
      // 26/11/2026 -> 27/11/2026
      expect(screen.getByText("26/11/2026")).toBeInTheDocument();
      expect(screen.getByText("27/11/2026")).toBeInTheDocument();
      expect(screen.getByText("2 days")).toBeInTheDocument();

      // Sick leave 05/12/2026
      expect(screen.getAllByText("05/12/2026")).toHaveLength(2);
      expect(screen.getByText("1 day")).toBeInTheDocument();
    });
  });

  it("paginates history beyond 100 rows while keeping all-history totals complete", async () => {
    const secondPageRequest = {
      ...mockRequests[0],
      id: 103,
      start_date: "2026-12-20",
      end_date: "2026-12-20",
    };
    vi.mocked(leaveService.getAdminRequests)
      .mockResolvedValueOnce({
        results: mockRequests,
        count: 101,
        next: "?page=2",
        previous: null,
      })
      .mockResolvedValueOnce({
        results: [secondPageRequest],
        count: 101,
        next: null,
        previous: "?page=1",
      });

    renderModal();

    const nextPage = await screen.findByRole("button", { name: "Next history page" });
    expect(screen.getByText("101")).toBeInTheDocument();
    expect(screen.getByText(/Page 1 of 2/)).toBeInTheDocument();
    fireEvent.click(nextPage);

    await waitFor(() => {
      expect(screen.getAllByText("20/12/2026").length).toBeGreaterThan(0);
    });
    expect(leaveService.getAdminRequests).toHaveBeenLastCalledWith({
      user: "42",
      page_size: 100,
      page: 2,
    });
    expect(screen.getByText("101")).toBeInTheDocument();
    expect(leaveService.getAdminUserSummaries).toHaveBeenCalledWith({ user: "42", page_size: 1 });
  });

  it("shows a retryable error when the all-history summary fails", async () => {
    vi.mocked(leaveService.getAdminUserSummaries).mockRejectedValueOnce(new Error("offline"));
    renderModal();

    expect(await screen.findByText("Failed to load leave history")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));

    await waitFor(() => {
      expect(leaveService.getAdminUserSummaries).toHaveBeenCalledTimes(2);
    });
    expect(await screen.findByText(/All history/)).toBeInTheDocument();
  });

  it("shows a retryable error when only the current history page fails", async () => {
    vi.mocked(leaveService.getAdminRequests).mockRejectedValueOnce(new Error("offline"));
    renderModal();

    expect(await screen.findByText("Failed to load leave history")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));

    await waitFor(() => {
      expect(leaveService.getAdminRequests).toHaveBeenCalledTimes(2);
    });
    expect(await screen.findByText(/All history/)).toBeInTheDocument();
  });

  it("returns to the last valid history page when a page disappears", async () => {
    vi.mocked(leaveService.getAdminRequests)
      .mockResolvedValueOnce({
        results: mockRequests,
        count: 101,
        next: "?page=2",
        previous: null,
      })
      .mockRejectedValueOnce({ response: { status: 404 } });
    renderModal();

    fireEvent.click(await screen.findByRole("button", { name: "Next history page" }));

    await waitFor(() => {
      expect(leaveService.getAdminRequests).toHaveBeenLastCalledWith({
        user: "42",
        page_size: 100,
        page: 1,
      });
    });
    expect(screen.queryByText("Failed to load leave history")).not.toBeInTheDocument();
  });

  it("renders vacation and sick leave badges with correct statuses", async () => {
    renderModal();

    await waitFor(() => {
      expect(screen.getByText("Vacation")).toBeInTheDocument();
      expect(screen.getByText("Sick Leave")).toBeInTheDocument();
      expect(screen.getByText("Approved")).toBeInTheDocument();
      expect(screen.getByText("Pending")).toBeInTheDocument();
    });
  });

  it("calls onApprove when approve button is clicked for pending item", async () => {
    const onApprove = vi.fn();
    renderModal({ onApprove });

    await waitFor(() => {
      const approveBtn = screen.getByRole("button", {
        name: /Approve leave from 05\/12\/2026 to 05\/12\/2026/i,
      });
      fireEvent.click(approveBtn);
    });

    expect(onApprove).toHaveBeenCalledWith(102);
  });

  it("opens reject reason dialog and submits reason", async () => {
    const onReject = vi.fn();
    renderModal({ onReject });

    await waitFor(() => {
      const rejectBtn = screen.getByRole("button", {
        name: /Reject leave from 05\/12\/2026 to 05\/12\/2026/i,
      });
      fireEvent.click(rejectBtn);
    });

    expect(screen.getByText("Reject Leave Request")).toBeInTheDocument();
    const reasonInput = screen.getByPlaceholderText(/Reason for rejection/i);
    fireEvent.change(reasonInput, { target: { value: "  Insufficient staffing  " } });

    const confirmRejectBtn = screen.getByRole("button", { name: "Reject Request" });
    fireEvent.click(confirmRejectBtn);

    expect(onReject).toHaveBeenCalledWith(102, "Insufficient staffing");
  });

  it("keeps Reject Request disabled and does not call onReject when reason is only whitespace", async () => {
    const onReject = vi.fn();
    renderModal({ onReject });

    await waitFor(() => {
      const rejectBtn = screen.getByRole("button", {
        name: /Reject leave from 05\/12\/2026 to 05\/12\/2026/i,
      });
      fireEvent.click(rejectBtn);
    });

    expect(screen.getByText("Reject Leave Request")).toBeInTheDocument();
    const reasonInput = screen.getByPlaceholderText(/Reason for rejection/i);
    fireEvent.change(reasonInput, { target: { value: "   " } });

    const confirmRejectBtn = screen.getByRole("button", { name: "Reject Request" });
    expect(confirmRejectBtn).toBeDisabled();

    fireEvent.click(confirmRejectBtn);
    expect(onReject).not.toHaveBeenCalled();
  });

  it("hides Approve and Reject actions on the viewer's own pending request", async () => {
    authState.viewerId = 42;
    renderModal();

    await waitFor(() => {
      expect(screen.getByText("Sick Leave")).toBeInTheDocument();
      expect(screen.getByText("Pending")).toBeInTheDocument();
    });

    expect(
      screen.queryByRole("button", {
        name: /Approve leave from 05\/12\/2026 to 05\/12\/2026/i,
      })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", {
        name: /Reject leave from 05\/12\/2026 to 05\/12\/2026/i,
      })
    ).not.toBeInTheDocument();
  });

  it("keeps Approve and Reject actions on a pending request owned by another user", async () => {
    authState.viewerId = 999;
    renderModal();

    await waitFor(() => {
      expect(
        screen.getByRole("button", {
          name: /Approve leave from 05\/12\/2026 to 05\/12\/2026/i,
        })
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", {
          name: /Reject leave from 05\/12\/2026 to 05\/12\/2026/i,
        })
      ).toBeInTheDocument();
    });
  });

  it("disables decision actions while an admin decision is pending", async () => {
    renderModal({ isDecisionPending: true });

    await waitFor(() => {
      expect(
        screen.getByRole("button", {
          name: /Approve leave from 05\/12\/2026 to 05\/12\/2026/i,
        })
      ).toBeDisabled();
      expect(
        screen.getByRole("button", {
          name: /Reject leave from 05\/12\/2026 to 05\/12\/2026/i,
        })
      ).toBeDisabled();
    });
  });

  it("shows empty state when employee has no requests", async () => {
    vi.mocked(leaveService.getAdminRequests).mockResolvedValue({
      results: [],
      count: 0,
      next: null,
      previous: null,
    });

    renderModal();

    await waitFor(() => {
      expect(screen.getByText("No leave records found")).toBeInTheDocument();
    });
  });
});

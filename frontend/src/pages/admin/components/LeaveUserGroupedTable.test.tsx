import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { LeaveUserGroupedTable } from "./LeaveUserGroupedTable";
import type { AdminLeaveUserSummary } from "@/types";

vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
);

const mockSummaries: AdminLeaveUserSummary[] = [
  {
    user_id: 10,
    user_name: "xhuliana.sina",
    user_full_name: "Xhuliana Sina",
    team_name: "Core Platform",
    request_count: 3,
    pending_count: 1,
    approved_count: 2,
    rejected_count: 0,
    vacation_count: 2,
    sick_count: 1,
    recovery_holiday_count: 0,
    approved_vacation_days: 7,
    pending_vacation_days: 0,
    approved_sick_days: 0,
    pending_sick_days: 1,
    approved_recovery_holiday_days: 0,
    pending_recovery_holiday_days: 0,
    vacation_available_balance: 10,
  },
  {
    user_id: 20,
    user_name: "elton.ngresi",
    user_full_name: "Elton Ngresi",
    team_name: "Infra SRE",
    request_count: 2,
    pending_count: 0,
    approved_count: 2,
    rejected_count: 0,
    vacation_count: 2,
    sick_count: 0,
    recovery_holiday_count: 0,
    approved_vacation_days: 10,
    pending_vacation_days: 0,
    approved_sick_days: 0,
    pending_sick_days: 0,
    approved_recovery_holiday_days: 0,
    pending_recovery_holiday_days: 0,
    vacation_available_balance: 8,
  },
];

describe("LeaveUserGroupedTable", () => {
  const dummyServer = {
    search: "",
    onSearchChange: vi.fn(),
    page: 1,
    total: 2,
    onPageChange: vi.fn(),
  };

  it("renders server-aggregated employee rows with zero-pill metrics", () => {
    render(
      <LeaveUserGroupedTable
        summaries={mockSummaries}
        onSelectUser={vi.fn()}
        server={dummyServer}
      />
    );

    expect(screen.getByText("Xhuliana Sina")).toBeInTheDocument();
    expect(screen.getByText("@xhuliana.sina")).toBeInTheDocument();
    expect(screen.getByText("Elton Ngresi")).toBeInTheDocument();
    expect(screen.getByText("@elton.ngresi")).toBeInTheDocument();

    expect(screen.getByText("3 requests")).toBeInTheDocument();
    expect(screen.getByText("7d used")).toBeInTheDocument();
    expect(screen.getByText("1 pending")).toBeInTheDocument();
    expect(screen.getByText("10d left")).toBeInTheDocument();

    expect(screen.getByText("2 requests")).toBeInTheDocument();
    expect(screen.getByText("10d used")).toBeInTheDocument();
    expect(screen.getByText("8d left")).toBeInTheDocument();
  });

  it("triggers onSelectUser when Review leave button is clicked", () => {
    const onSelectUser = vi.fn();
    render(
      <LeaveUserGroupedTable
        summaries={mockSummaries}
        onSelectUser={onSelectUser}
        server={dummyServer}
      />
    );

    const xhulianaBtn = screen.getByRole("button", { name: "Review leave for Xhuliana Sina" });
    fireEvent.click(xhulianaBtn);

    expect(onSelectUser).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 10,
        userFullName: "Xhuliana Sina",
        totalRequests: 3,
        vacationAvailableBalance: 10,
      })
    );
  });
});

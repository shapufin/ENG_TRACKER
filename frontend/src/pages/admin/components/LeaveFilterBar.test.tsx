import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { LeaveWorkspaceToolbar } from "./LeaveFilterBar";

describe("LeaveWorkspaceToolbar", () => {
  const renderToolbar = (
    overrides: Partial<React.ComponentProps<typeof LeaveWorkspaceToolbar>> = {}
  ) =>
    render(
      <LeaveWorkspaceToolbar
        viewMode="by_user"
        onViewModeChange={vi.fn()}
        employeeCount={4}
        totalRecordCount={9}
        filteredRecordCount={9}
        searchQuery=""
        onSearchChange={vi.fn()}
        filterStatus="all"
        onStatusChange={vi.fn()}
        filterType="all"
        onTypeChange={vi.fn()}
        statusCounts={{ total: 9, pending: 4, approved: 3, rejected: 2 }}
        typeCounts={{ vacation: 6, sick: 2, recovery_holiday: 1 }}
        dateFrom=""
        dateTo=""
        onDateRangeChange={vi.fn()}
        lowBalanceOnly={false}
        onClearLowBalance={vi.fn()}
        onResetFilters={vi.fn()}
        {...overrides}
      />
    );

  it("renders view tabs, search, status/type selects, and date range popover trigger", () => {
    renderToolbar();
    expect(screen.getByRole("button", { name: /by employee/i, pressed: true })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /all requests/i, pressed: false })
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Search leave requests")).toBeInTheDocument();
    expect(screen.getByLabelText("Filter by status")).toBeInTheDocument();
    expect(screen.getByLabelText("Filter by leave type")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /filter date range/i })).toBeInTheDocument();
    // The e2e height guard finds a page's filter row by this marker.
    expect(document.querySelector("[data-filter-toolbar]")).toContainElement(
      screen.getByRole("button", { name: /filter date range/i })
    );
  });

  it("switches view mode when clicking All Requests tab", () => {
    const onViewModeChange = vi.fn();
    renderToolbar({ onViewModeChange });
    fireEvent.click(screen.getByRole("button", { name: /all requests/i }));
    expect(onViewModeChange).toHaveBeenCalledWith("all");
  });

  it("shows active filter summary and reset button when filters are active", () => {
    const onResetFilters = vi.fn();
    renderToolbar({ filterStatus: "pending", totalRecordCount: 4, onResetFilters });
    expect(screen.getByText(/4 matching requests/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /reset filters/i }));
    expect(onResetFilters).toHaveBeenCalledTimes(1);
  });
});

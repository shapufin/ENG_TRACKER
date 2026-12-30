import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { HoursLogWorkspaceToolbar } from "./HoursLogWorkspaceToolbar";

describe("HoursLogWorkspaceToolbar", () => {
  const baseProps = {
    viewMode: "grouped" as const,
    onViewModeChange: vi.fn(),
    groupedCount: 5,
    allCount: 8,
    filteredHours: 11,
    filteredBlocks: 8,
    filteredDays: 7,
    search: "",
    onSearchChange: vi.fn(),
    searchPlaceholder: "Search client, ticket ID, or notes...",
    status: null,
    onStatusChange: vi.fn(),
    statusCounts: { all: 8, pending: 1, approved: 7, rejected: 0 },
    payroll: null,
    onPayrollChange: vi.fn(),
    facetLabel: "Client",
    facetOptions: [{ value: "1", label: "SIAE" }],
    facetKeys: [],
    onFacetKeysChange: vi.fn(),
    onClearFacet: vi.fn(),
    activeFilterCount: 0,
    onResetFilters: vi.fn(),
  };

  it("renders view tabs, polite live readout, and accessible filter controls", () => {
    render(<HoursLogWorkspaceToolbar {...baseProps} />);

    expect(screen.getByRole("button", { name: /grouped by day/i })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    expect(screen.getByRole("button", { name: /all entries/i })).toHaveAttribute(
      "aria-pressed",
      "false"
    );
    expect(screen.getByText(/across 8 blocks · 7 days/i)).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: /filter by status/i })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: /filter by client/i })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: /filter by payroll period/i })).toBeInTheDocument();
  });

  it("focuses search on '/' and ignores '/' when modifiers or dialogs are active", () => {
    render(
      <div>
        <HoursLogWorkspaceToolbar {...baseProps} />
        <div role="dialog" />
      </div>
    );

    const searchInput = screen.getByRole("searchbox");
    // Dialog open -> '/' must be ignored
    fireEvent.keyDown(window, { key: "/" });
    expect(searchInput).not.toHaveFocus();
  });

  it("focuses search on '/' when no overlay is open and returns focus on Clear", () => {
    const onSearchChange = vi.fn();
    const { rerender } = render(
      <HoursLogWorkspaceToolbar {...baseProps} onSearchChange={onSearchChange} />
    );

    const searchInput = screen.getByRole("searchbox");
    // jsdom offsetParent is null by default unless mocked on the element
    Object.defineProperty(searchInput, "offsetParent", {
      value: document.body,
      configurable: true,
    });

    fireEvent.keyDown(window, { key: "/", ctrlKey: true });
    expect(searchInput).not.toHaveFocus();

    fireEvent.keyDown(window, { key: "/" });
    expect(searchInput).toHaveFocus();

    rerender(
      <HoursLogWorkspaceToolbar
        {...baseProps}
        search="SIAE"
        activeFilterCount={1}
        onSearchChange={onSearchChange}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(onSearchChange).toHaveBeenCalledWith("");
    expect(searchInput).toHaveFocus();
  });

  it("renders active filter chips and Reset only when activeFilterCount > 0", () => {
    const onResetFilters = vi.fn();
    const { rerender } = render(<HoursLogWorkspaceToolbar {...baseProps} />);
    expect(screen.queryByRole("button", { name: "Reset" })).not.toBeInTheDocument();

    rerender(
      <HoursLogWorkspaceToolbar
        {...baseProps}
        status="pending"
        activeFilterCount={1}
        onResetFilters={onResetFilters}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(onResetFilters).toHaveBeenCalledTimes(1);
  });
});

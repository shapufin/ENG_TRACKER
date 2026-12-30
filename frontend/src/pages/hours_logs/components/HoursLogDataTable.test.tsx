import { describe, it, expect, vi, beforeAll } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { HoursLogDataTable } from "./HoursLogDataTable";
import type { AppColumnDef } from "@/components/ui/tableTypes";

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

interface Row {
  id: number;
  date: string;
  user: number;
  status: string;
  hours: number;
}

const columns: AppColumnDef<Row>[] = [
  { id: "date", accessorKey: "date", header: "Date", meta: { priority: 1 } },
  { id: "hours", accessorKey: "hours", header: "Hours", meta: { priority: 1 } },
  { id: "status", accessorKey: "status", header: "Status", meta: { priority: 1 } },
];

const data: Row[] = [
  { id: 41, date: "2026-11-15", user: 1, status: "approved", hours: 2 },
  { id: 42, date: "2026-11-15", user: 1, status: "approved", hours: 3 },
  { id: 43, date: "2026-11-14", user: 1, status: "approved", hours: 1.5 },
];

const baseToolbar = {
  viewMode: "grouped" as const,
  onViewModeChange: vi.fn(),
  groupedCount: 2,
  allCount: 3,
  filteredHours: 6.5,
  filteredBlocks: 3,
  filteredDays: 2,
  search: "",
  onSearchChange: vi.fn(),
  searchPlaceholder: "Search...",
  status: null,
  onStatusChange: vi.fn(),
  statusCounts: { all: 3, pending: 1, approved: 2, rejected: 0 },
  payroll: null,
  onPayrollChange: vi.fn(),
  facetKeys: [],
  onFacetKeysChange: vi.fn(),
  onClearFacet: vi.fn(),
  activeFilterCount: 0,
  onResetFilters: vi.fn(),
};

describe("HoursLogDataTable", () => {
  it("groups multi-block days collapsed by default, expands children, and shows filtered total", () => {
    render(
      <HoursLogDataTable
        columns={columns}
        data={data}
        rowSelection={{}}
        onRowSelectionChange={vi.fn()}
        storageKey="test-hours-table"
        workspaceToolbar={baseToolbar}
      />
    );

    // Multi-block approved day summary row is present and collapsed by default
    const expandBtn = screen.getByRole("button", { name: /Expand 2 blocks on 15\/11\/2026/i });
    expect(expandBtn).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText("5h total")).toBeInTheDocument();

    // No duplicate standalone Expand/Collapse button
    expect(screen.queryByRole("button", { name: /^(Expand|Collapse)$/i })).not.toBeInTheDocument();

    // Group checkbox uses human-readable date + count, not raw internal key
    expect(
      screen.getByRole("checkbox", { name: "Select all 2 entries in 15/11/2026 (2 blocks)" })
    ).toBeInTheDocument();

    // Singleton row is flat
    const singletonCell = screen.getByText("2026-11-14");
    expect(singletonCell.closest("tr")).not.toHaveAttribute("data-group-child");
    // Child rows of collapsed group are not rendered yet
    expect(screen.queryByText("2026-11-15")).not.toBeInTheDocument();

    // Totals footer displays once
    expect(screen.getByText("Filtered total (3 blocks)")).toBeInTheDocument();
    expect(screen.getAllByText("6.5h").length).toBeGreaterThanOrEqual(1);

    // Expand reveals child rows marked as group children
    fireEvent.click(expandBtn);
    const childCells = screen.getAllByText("2026-11-15");
    expect(childCells).toHaveLength(2);
    for (const cell of childCells) {
      expect(cell.closest("tr")).toHaveAttribute("data-group-child", "true");
    }
    expect(childCells[0].closest("tr")).not.toHaveAttribute("data-group-last");
    expect(childCells[1].closest("tr")).toHaveAttribute("data-group-last", "true");
  });

  it("auto-expands multi-block groups that contain a pending entry", () => {
    const withPending: Row[] = [
      { id: 41, date: "2026-11-15", user: 1, status: "pending", hours: 2 },
      { id: 42, date: "2026-11-15", user: 1, status: "approved", hours: 3 },
    ];
    render(
      <HoursLogDataTable
        columns={columns}
        data={withPending}
        rowSelection={{}}
        onRowSelectionChange={vi.fn()}
        storageKey="test-hours-table-pending"
        workspaceToolbar={baseToolbar}
      />
    );

    const collapseBtn = screen.getByRole("button", {
      name: /Collapse 2 blocks on 15\/11\/2026/i,
    });
    expect(collapseBtn).toHaveAttribute("aria-expanded", "true");
    expect(screen.getAllByText("2026-11-15")).toHaveLength(2);
  });

  it("renders all rows flat in 'all' mode and triggers onRowClick", () => {
    const onRowClick = vi.fn();
    render(
      <HoursLogDataTable
        columns={columns}
        data={data}
        rowSelection={{}}
        onRowSelectionChange={vi.fn()}
        storageKey="test-hours-table-all"
        onRowClick={onRowClick}
        workspaceToolbar={{ ...baseToolbar, viewMode: "all" }}
      />
    );

    expect(screen.getAllByText("2026-11-15")).toHaveLength(2);
    fireEvent.click(screen.getByText("2026-11-14"));
    expect(onRowClick).toHaveBeenCalledWith(data[2]);
  });

  it("leaves rejected hours out of day sums and the filtered total unless Rejected is selected", () => {
    const rows: Row[] = [
      { id: 1, date: "2026-11-15", user: 1, status: "approved", hours: 2 },
      { id: 2, date: "2026-11-15", user: 1, status: "rejected", hours: 3 },
    ];
    const table = (status: "rejected" | null, shown: Row[]) => (
      <HoursLogDataTable
        columns={columns}
        data={shown}
        rowSelection={{}}
        onRowSelectionChange={vi.fn()}
        storageKey="test-hours-rejected"
        workspaceToolbar={{ ...baseToolbar, status }}
      />
    );
    const { rerender } = render(table(null, rows));
    expect(screen.getByText("2h total")).toBeInTheDocument();
    expect(screen.getByText(/Filtered total/).parentElement).toHaveTextContent(/2h$/);

    rerender(table("rejected", [rows[1], { ...rows[1], id: 3 }]));
    expect(screen.getByText("6h total")).toBeInTheDocument();
    expect(screen.getByText(/Filtered total/).parentElement).toHaveTextContent(/6h$/);
  });
});

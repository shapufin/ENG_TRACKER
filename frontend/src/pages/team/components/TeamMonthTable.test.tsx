import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import type { RowSelectionState } from "@tanstack/react-table";
import { TeamMonthTable } from "./TeamMonthTable";
import type { MonthlyTableSection } from "./TeamMonthTable";
import { MOBILE_CARD_QUERY } from "@/components/ui/DataTableCards";
import type { AppColumnDef } from "@/components/ui/tableTypes";

type Row = { id: number; user: number; user_name: string; status: string };

const columns: AppColumnDef<Row>[] = [
  { accessorKey: "user_name", header: "Employee" },
  { accessorKey: "status", header: "Status" },
];

const sections: MonthlyTableSection<Row>[] = [
  {
    key: "2026-11",
    title: "November 2026",
    rows: [{ id: 1, user: 7, user_name: "Alice", status: "pending" }],
    summary: "1 block · 2.0h",
    pendingLabel: "1 pending",
  },
  {
    key: "2026-10",
    title: "October 2026",
    rows: [
      { id: 2, user: 8, user_name: "Bob", status: "approved" },
      { id: 3, user: 9, user_name: "Carol", status: "pending" },
    ],
    summary: "2 blocks · 5.0h",
    pendingLabel: "1 pending",
  },
];

function SelectionWrapper({
  onCollapse,
  onSelectionChange,
  mobileCard,
}: {
  onCollapse?: (ids: string[]) => void;
  onSelectionChange?: (s: RowSelectionState) => void;
  mobileCard?: { title: string; hero?: string; status?: string; meta?: string[] };
}) {
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  return (
    <TeamMonthTable
      sections={sections}
      columns={columns}
      enableRowSelection
      rowSelection={rowSelection}
      mobileCard={mobileCard}
      onRowSelectionChange={(updater) => {
        setRowSelection((prev) => {
          const next = typeof updater === "function" ? updater(prev) : updater;
          onSelectionChange?.(next);
          return next;
        });
      }}
      onSectionCollapse={onCollapse}
    />
  );
}

type ROCallback = (entries: { contentRect: { width: number } }[]) => void;
let resizeCallbacks: ROCallback[] = [];
const pendingFrames = new Map<number, FrameRequestCallback>();
let nextFrameId = 0;
const flushFrames = () => {
  const frames = [...pendingFrames.values()];
  pendingFrames.clear();
  for (const cb of frames) cb(0);
};
const resizeTo = (width: number) =>
  act(() => {
    for (const cb of resizeCallbacks) cb([{ contentRect: { width } }]);
    flushFrames();
  });

beforeEach(() => {
  resizeCallbacks = [];
  pendingFrames.clear();
  nextFrameId = 0;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(cb: ROCallback) {
        resizeCallbacks.push(cb);
      }
      observe() {}
      disconnect() {}
      unobserve() {}
    }
  );
  // Width updates are coalesced per animation frame; queue them and flush on resize.
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    const id = ++nextFrameId;
    pendingFrames.set(id, cb);
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => {
    pendingFrames.delete(id);
  });
});

afterEach(() => vi.unstubAllGlobals());

describe("TeamMonthTable", () => {
  it("renders every month as a group row inside ONE table, not a card per month", () => {
    const { container } = render(<SelectionWrapper />);
    const tables = screen.getAllByRole("table");
    expect(tables).toHaveLength(1);
    const table = tables[0];
    expect(within(table).getByText("November 2026")).toBeInTheDocument();
    expect(within(table).getByText("October 2026")).toBeInTheDocument();
    // Group rows are <tr> elements inside the same tbody.
    expect(container.querySelectorAll("tbody tr").length).toBeGreaterThanOrEqual(3);
  });

  it("month group rows carry a collapse toggle, a select-all checkbox and the summary", () => {
    render(<SelectionWrapper />);
    const toggle = screen.getByRole("button", { name: /November 2026/ });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("checkbox", { name: /November 2026/i })).toBeInTheDocument();
    expect(screen.getByText("1 block · 2.0h")).toBeInTheDocument();
    expect(screen.getAllByText("1 pending").length).toBeGreaterThan(0);
  });

  it("month toggles are 44px on touch", () => {
    render(<SelectionWrapper />);
    for (const toggle of screen.getAllByRole("button", { expanded: false })) {
      expect(toggle.className).toContain("pointer-coarse:min-h-11");
    }
  });

  it("only the newest month is expanded; toggling a month reveals and hides its rows", () => {
    const onCollapse = vi.fn();
    render(<SelectionWrapper onCollapse={onCollapse} />);
    expect(screen.getByText("Alice")).toBeInTheDocument();
    expect(screen.queryByText("Bob")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /October 2026/ }));
    expect(screen.getByText("Bob")).toBeInTheDocument();
    expect(screen.getByText("Carol")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /November 2026/ }));
    expect(screen.queryByText("Alice")).not.toBeInTheDocument();
    expect(onCollapse).toHaveBeenCalledWith(["1"]);
  });

  it("has no Columns menu and no sort affordances on headers", () => {
    const { container } = render(<SelectionWrapper />);
    expect(screen.queryByRole("button", { name: /Columns/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Sort by/ })).not.toBeInTheDocument();
    expect(container.querySelector("[aria-sort]")).toBeNull();
  });

  it("renders an open section's first 100 rows and reveals the rest on demand", () => {
    const many: MonthlyTableSection<Row>[] = [
      {
        key: "2026-11",
        title: "November 2026",
        rows: Array.from({ length: 130 }, (_, i) => ({
          id: i + 1,
          user: i + 1,
          user_name: `Person ${i + 1}`,
          status: "approved",
        })),
      },
    ];
    render(<TeamMonthTable sections={many} columns={columns} defaultOpenAll />);

    expect(screen.getByText("Person 1")).toBeInTheDocument();
    expect(screen.getByText("Person 100")).toBeInTheDocument();
    expect(screen.queryByText("Person 101")).not.toBeInTheDocument();

    const showAllButton = screen.getByRole("button", {
      name: "Show all 130 entries in November 2026",
    });
    showAllButton.focus();
    fireEvent.click(showAllButton);

    expect(screen.getByText("Person 130")).toBeInTheDocument();
    expect(document.activeElement).toBe(showAllButton);
    expect(screen.getByRole("button", { name: "Show fewer entries in November 2026" })).toBe(
      showAllButton
    );
  });

  it("collapsing a section resets its progressive row window", () => {
    const many: MonthlyTableSection<Row>[] = [
      {
        key: "2026-11",
        title: "November 2026",
        rows: Array.from({ length: 130 }, (_, i) => ({
          id: i + 1,
          user: i + 1,
          user_name: `Person ${i + 1}`,
          status: "approved",
        })),
      },
    ];
    render(<TeamMonthTable sections={many} columns={columns} defaultOpenAll />);

    fireEvent.click(screen.getByRole("button", { name: "Show all 130 entries in November 2026" }));
    expect(screen.getByText("Person 130")).toBeInTheDocument();

    const toggle = screen.getByRole("button", { name: /^November 2026$/ });
    fireEvent.click(toggle);
    fireEvent.click(toggle);

    expect(screen.queryByText("Person 101")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Show all 130 entries in November 2026" })
    ).toBeInTheDocument();
  });

  it("select-all in a section covers rows hidden behind the progressive window", () => {
    const many: MonthlyTableSection<Row>[] = [
      {
        key: "2026-11",
        title: "November 2026",
        rows: Array.from({ length: 130 }, (_, i) => ({
          id: i + 1,
          user: i + 1,
          user_name: `Person ${i + 1}`,
          status: "approved",
        })),
      },
    ];
    const onSelectionChange = vi.fn();
    function Wrapper() {
      const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
      return (
        <TeamMonthTable
          sections={many}
          columns={columns}
          enableRowSelection
          rowSelection={rowSelection}
          onRowSelectionChange={(updater) => {
            setRowSelection((prev) => {
              const next = typeof updater === "function" ? updater(prev) : updater;
              onSelectionChange(next);
              return next;
            });
          }}
          defaultOpenAll
        />
      );
    }
    render(<Wrapper />);

    fireEvent.click(screen.getByRole("checkbox", { name: /Select all in November 2026/i }));

    const last = onSelectionChange.mock.calls.at(-1)?.[0] as RowSelectionState;
    expect(Object.keys(last).filter((k) => last[k])).toHaveLength(130);
  });

  it("auto-hides priority-3 then priority-2 columns when narrow; Status and Actions always render", () => {
    const fitColumns: AppColumnDef<Row>[] = [
      {
        id: "user_name",
        accessorKey: "user_name",
        header: "Employee",
        size: 170,
        meta: { priority: 1 },
      },
      { id: "date", header: "Date", size: 110, meta: { priority: 1 } },
      { id: "payroll", header: "Payroll", size: 150, meta: { priority: 3 } },
      { id: "client", header: "Client", size: 120, meta: { priority: 2 } },
      { id: "ticket", header: "Ticket ID", size: 130, meta: { priority: 3 } },
      { id: "status", accessorKey: "status", header: "Status", size: 140, meta: { priority: 1 } },
      { id: "actions", header: "Actions", size: 150, meta: { priority: 1 } },
    ];
    render(<TeamMonthTable sections={sections} columns={fitColumns} />);
    // Unmeasured: every column shows.
    expect(screen.getByRole("columnheader", { name: "Ticket ID" })).toBeInTheDocument();

    // 970px of size hints into 800px: both priority-3 columns drop, Client stays.
    resizeTo(800);
    expect(screen.queryByRole("columnheader", { name: "Ticket ID" })).not.toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "Payroll" })).not.toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Client" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Status" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Actions" })).toBeInTheDocument();

    // 500px: the priority-2 Client drops too; priority-1 Status/Actions remain.
    resizeTo(500);
    expect(screen.queryByRole("columnheader", { name: "Client" })).not.toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Status" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Actions" })).toBeInTheDocument();
  });

  it("a collapsed month's select-all checkbox is disabled so hidden rows cannot be bulk-selected", () => {
    render(<SelectionWrapper />);
    // October renders collapsed by default; November is the open newest month.
    expect(screen.getByRole("checkbox", { name: /October 2026/i })).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: /November 2026/i })).toBeEnabled();

    fireEvent.click(screen.getByRole("button", { name: /October 2026/ }));
    expect(screen.getByRole("checkbox", { name: /October 2026/i })).toBeEnabled();
  });

  it("a month checkbox selects exactly that month's rows", () => {
    const onSelectionChange = vi.fn();
    render(<SelectionWrapper onSelectionChange={onSelectionChange} />);
    fireEvent.click(screen.getByRole("button", { name: /October 2026/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /October 2026/i }));
    expect(onSelectionChange).toHaveBeenCalled();
    const last = onSelectionChange.mock.calls.at(-1)?.[0] as RowSelectionState;
    expect(last).toEqual({ "2": true, "3": true });
  });

  it.each([
    ["selection only", true, false],
    ["expander only", false, true],
    ["selection + expander", true, true],
    ["neither", false, false],
  ] as const)(
    "every row's total column span equals the header cell count (%s)",
    (_label, withSelection, withExpander) => {
      const expandable = withExpander;
      const { container } = render(
        <TeamMonthTable
          sections={sections}
          columns={columns}
          enableRowSelection={withSelection}
          rowSelection={{}}
          defaultOpenAll
          canExpandRow={expandable ? () => true : undefined}
          renderExpandedRow={expandable ? () => <div>sub</div> : undefined}
          expandedRowId={expandable ? "2" : null}
          onToggleExpand={expandable ? vi.fn() : undefined}
        />
      );
      const headerCellCount = container
        .querySelectorAll("thead tr")[0]
        .querySelectorAll("th").length;
      const bodyRows = container.querySelectorAll("tbody tr");
      expect(bodyRows.length).toBeGreaterThan(0);
      bodyRows.forEach((tr) => {
        const span = [...tr.querySelectorAll("td, th")].reduce(
          (sum, td) => sum + (Number(td.getAttribute("colspan")) || 1),
          0
        );
        expect(span, `row span mismatch in: ${tr.textContent?.slice(0, 40)}`).toBe(headerCellCount);
      });
    }
  );

  it("phone cards expand to show sub-row content for expandable rows", () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn().mockImplementation((query: string) => ({
        matches: query === MOBILE_CARD_QUERY,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }))
    );
    const onToggleExpand = vi.fn();
    render(
      <TeamMonthTable
        sections={sections}
        columns={columns}
        mobileCard={{ title: "user_name", status: "status" }}
        defaultOpenAll
        canExpandRow={() => true}
        renderExpandedRow={() => <div>block sub-row</div>}
        expandedRowId={null}
        onToggleExpand={onToggleExpand}
      />
    );
    const expandButtons = screen.getAllByRole("button", { name: /^Expand blocks/ });
    expect(expandButtons.length).toBeGreaterThan(0);
    fireEvent.click(expandButtons[0]);
    expect(onToggleExpand).toHaveBeenCalled();

    render(
      <TeamMonthTable
        sections={sections}
        columns={columns}
        mobileCard={{ title: "user_name", status: "status" }}
        defaultOpenAll
        canExpandRow={() => true}
        renderExpandedRow={() => <div>block sub-row</div>}
        expandedRowId="1"
        onToggleExpand={onToggleExpand}
      />
    );
    expect(screen.getByText("block sub-row")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Collapse blocks/ }).length).toBeGreaterThan(0);
  });

  it("offers per-month select-all on phone cards once a month is expanded", () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn().mockImplementation((query: string) => ({
        matches: query === MOBILE_CARD_QUERY,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }))
    );
    const onSelectionChange = vi.fn();
    render(
      <SelectionWrapper
        onSelectionChange={onSelectionChange}
        mobileCard={{ title: "user_name", status: "status" }}
      />
    );

    // November is open by default: its card list has a select-all.
    const novemberSelectAll = screen.getByRole("checkbox", {
      name: "Select all rows on this page",
    });
    fireEvent.click(novemberSelectAll);
    expect(onSelectionChange).toHaveBeenLastCalledWith({ "1": true });

    // October is collapsed: expand it, then its own select-all appears.
    fireEvent.click(screen.getByRole("button", { name: /October 2026/ }));
    const selectAlls = screen.getAllByRole("checkbox", {
      name: "Select all rows on this page",
    });
    expect(selectAlls).toHaveLength(2);
    fireEvent.click(selectAlls[1]);
    const last = onSelectionChange.mock.calls.at(-1)?.[0] as RowSelectionState;
    expect(last).toEqual({ "1": true, "2": true, "3": true });
  });

  it("phone select-all only selects rows currently visible before Show all", () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn().mockImplementation((query: string) => ({
        matches: query === MOBILE_CARD_QUERY,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }))
    );
    const many: MonthlyTableSection<Row>[] = [
      {
        key: "2026-11",
        title: "November 2026",
        rows: Array.from({ length: 130 }, (_, i) => ({
          id: i + 1,
          user: i + 1,
          user_name: `Person ${i + 1}`,
          status: "pending",
        })),
      },
    ];
    const onSelectionChange = vi.fn();
    function Wrapper() {
      const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
      return (
        <TeamMonthTable
          sections={many}
          columns={columns}
          enableRowSelection
          rowSelection={rowSelection}
          mobileCard={{ title: "user_name", status: "status" }}
          onRowSelectionChange={(updater) => {
            setRowSelection((prev) => {
              const next = typeof updater === "function" ? updater(prev) : updater;
              onSelectionChange(next);
              return next;
            });
          }}
          defaultOpenAll
        />
      );
    }
    render(<Wrapper />);

    expect(screen.getByText("Person 100")).toBeInTheDocument();
    expect(screen.queryByText("Person 101")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select all rows on this page" }));

    const last = onSelectionChange.mock.calls.at(-1)?.[0] as RowSelectionState;
    expect(Object.keys(last).filter((key) => last[key])).toHaveLength(100);
    expect(last["101"]).not.toBe(true);
  });

  it("shows an older month's rows when the newest month fills the table's default page", () => {
    // Regression (Team Overview, production, Dec 2026): the table's row model is
    // paginated and TanStack's default pageSize is 10. Sections resolve their rows
    // through that model, so with ten rows in the newest month every older section
    // resolved to nothing — its header opened and stayed empty.
    const novRows: Row[] = Array.from({ length: 10 }, (_, i) => ({
      id: i + 1,
      user: 100 + i,
      user_name: `Nov ${i + 1}`,
      status: "pending",
    }));
    const octRows: Row[] = [
      { id: 11, user: 111, user_name: "Oct eleven", status: "pending" },
      { id: 12, user: 112, user_name: "Oct twelve", status: "pending" },
      { id: 13, user: 113, user_name: "Oct thirteen", status: "pending" },
    ];
    const bigSections: MonthlyTableSection<Row>[] = [
      {
        key: "2026-11",
        title: "November 2026",
        rows: novRows,
        summary: "10 blocks",
        pendingLabel: "10 pending",
      },
      {
        key: "2026-10",
        title: "October 2026",
        rows: octRows,
        summary: "3 blocks",
        pendingLabel: "3 pending",
      },
    ];

    render(<TeamMonthTable sections={bigSections} columns={columns} />);
    expect(screen.queryByText("Oct eleven")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /October 2026/ }));

    expect(screen.getByText("Oct eleven")).toBeInTheDocument();
    expect(screen.getByText("Oct twelve")).toBeInTheDocument();
    expect(screen.getByText("Oct thirteen")).toBeInTheDocument();
  });
});

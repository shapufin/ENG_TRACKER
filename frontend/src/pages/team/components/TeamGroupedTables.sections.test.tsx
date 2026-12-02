import { beforeEach, describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { TeamGroupedTables, type MonthlyTableSection } from "./TeamGroupedTables";
import type { AppColumnDef } from "@/components/ui/tableTypes";

type Row = { id: number; user: number; user_name: string };
const rows: Row[] = [
  { id: 1, user: 1, user_name: "Alice" },
  { id: 2, user: 1, user_name: "Bob" },
  { id: 3, user: 1, user_name: "Carol" },
  { id: 4, user: 1, user_name: "Dave" },
];
const buildSections = (data: Row[]): MonthlyTableSection<Row>[] => [
  {
    key: "2026-11",
    title: "November 2026",
    rows: data.filter((r) => r.id === 1),
    summary: "1 block",
  },
  {
    key: "2026-10",
    title: "October 2026",
    rows: data.filter((r) => r.id === 2 || r.id === 3),
    summary: "2 blocks",
  },
  {
    key: "2026-09",
    title: "September 2026",
    rows: data.filter((r) => r.id === 4),
    summary: "1 block",
  },
];
const columns: AppColumnDef<Row>[] = [{ accessorKey: "user_name", header: "Employee" }];
const columnsBuilder = () => columns;
const userMetaMap = new Map();

const renderTables = (onSectionCollapse?: (ids: string[]) => void) =>
  render(
    <TeamGroupedTables
      rows={rows}
      columnsBuilder={columnsBuilder}
      emptyCopy="none"
      memberGroupMode="range"
      userMetaMap={userMetaMap}
      buildSections={buildSections}
      onSectionCollapse={onSectionCollapse}
    />
  );

describe("TeamGroupedTables month sections", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
  });

  it("renders all months inside a single table with in-table group rows", () => {
    renderTables();
    expect(screen.getAllByRole("table")).toHaveLength(1);
    expect(screen.getByText("November 2026")).toBeInTheDocument();
    expect(screen.getByText("October 2026")).toBeInTheDocument();
    expect(screen.getByText("September 2026")).toBeInTheDocument();
  });

  it("only the newest month is expanded on first render", () => {
    renderTables();
    expect(screen.getByText("Alice")).toBeInTheDocument();
    expect(screen.queryByText("Bob")).not.toBeInTheDocument();
    expect(screen.queryByText("Dave")).not.toBeInTheDocument();
  });

  it("collapsing a section reports its row ids", () => {
    const onCollapse = vi.fn();
    renderTables(onCollapse);
    fireEvent.click(screen.getByRole("button", { name: /October 2026/ }));
    expect(onCollapse).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /November 2026/ }));
    expect(onCollapse).toHaveBeenCalledTimes(1);
    expect(onCollapse).toHaveBeenCalledWith(["1"]);
  });

  it("toggling one section does not hide the others", () => {
    renderTables();
    fireEvent.click(screen.getByRole("button", { name: /October 2026/ }));
    expect(screen.getByText("Bob")).toBeInTheDocument();
    expect(screen.getByText("Carol")).toBeInTheDocument();
    expect(screen.getByText("Alice")).toBeInTheDocument();
  });
});

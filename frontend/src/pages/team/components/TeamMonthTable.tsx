import React, { useCallback, useMemo, useState } from "react";
import { flexRender, useTable } from "@tanstack/react-table";
import type { OnChangeFn, RowSelectionState } from "@tanstack/react-table";
import { appFeatures, type AppColumnDef, type AppRow } from "@/components/ui/tableTypes";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DataTableCards,
  MOBILE_CARD_QUERY,
  type DataTableCardSpec,
} from "@/components/ui/DataTableCards";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { cn } from "@/lib/utils";
import {
  computeAutoVisibility,
  resolveFitColumnId,
  type FitColumn,
} from "@/components/ui/columnFit";
import { useContainerWidth } from "@/components/ui/useContainerWidth";
import { ChevronDown, ChevronRight } from "lucide-react";
import {
  TABLE_ACTIONS_CELL_CLASS,
  TABLE_ACTIONS_HEAD_CLASS,
  TABLE_BODY_CELL_CLASS,
  TABLE_BODY_DIVIDER_CLASS,
  TABLE_CELL_FIT_PX_CLASS,
  TABLE_CHECKBOX_HIT_CLASS,
  TABLE_HEAD_CELL_CLASS,
  TABLE_HEAD_ROW_CLASS,
} from "@/components/ui/tableStyles";

export interface GroupableRow {
  id: number;
  user: number;
  team_name?: string | null;
  status?: string;
}

export interface MonthlyTableSection<T extends GroupableRow> {
  key: string;
  title: string;
  rows: T[];
  summary?: string;
  pendingLabel?: string;
}

interface TeamMonthTableProps<T extends GroupableRow> {
  sections: MonthlyTableSection<T>[];
  columns: AppColumnDef<T>[];
  enableRowSelection?: boolean;
  rowSelectionDisabled?: boolean;
  rowSelection?: RowSelectionState;
  onRowSelectionChange?: OnChangeFn<RowSelectionState>;
  mobileCard?: DataTableCardSpec;
  getRowClassName?: (row: T) => string;
  /** Called with the row ids (`getRowId` strings) of a month section when it collapses. */
  onSectionCollapse?: (rowIds: string[]) => void;
  /**
   * The user's explicit Columns-menu choices (v2 override semantics, same as
   * DataTable's controlled `columnVisibility`): a `false` hides the column, a
   * `true` pins it against auto-fit. Merged over the auto-fit result.
   */
  columnVisibility?: Record<string, boolean>;
  /** Open every section initially instead of only the first (month default). */
  defaultOpenAll?: boolean;
  /** Row may expand to reveal inline sub-rows (e.g. same-day overtime blocks). */
  canExpandRow?: (row: T) => boolean;
  /** Sub-row content rendered in a full-width row under the expanded row. */
  renderExpandedRow?: (row: T) => React.ReactNode;
  /** Controlled expanded row id (`getRowId` string). */
  expandedRowId?: string | null;
  onToggleExpand?: (rowId: string) => void;
}

const getRowIdString = (row: GroupableRow) => row.id.toString();

const isFlexColumn = (id: string, flex: boolean | undefined) => id === "description" || !!flex;

const cellTitle = (value: unknown) =>
  typeof value === "string" || typeof value === "number" ? String(value) : undefined;

/** Rendered width of this table's selection column (`w-11` header and cells). */
const SELECTION_COLUMN_WIDTH = 44;
/** TanStack's default column size, for defs that set none. */
const DEFAULT_COLUMN_SIZE = 150;
/**
 * Rows rendered per open section before the "Show all" affordance. Sections are
 * unpaginated by design (a month or team keeps its rows together), but mounting
 * a whole multi-year history at once is what made grouping and accordion
 * toggles slow, so an open section starts with this window.
 */
const SECTION_INITIAL_ROWS = 100;

/**
 * Team Overview month-grouped table: ONE table whose month sections are
 * in-table group rows (chevron + select-all + title + summary), matching the
 * team-overview mockup. No Columns menu, no sorting, no per-month cards.
 */
export const TeamMonthTable = <T extends GroupableRow>({
  sections,
  columns,
  enableRowSelection = false,
  rowSelectionDisabled = false,
  rowSelection,
  onRowSelectionChange,
  mobileCard,
  getRowClassName,
  onSectionCollapse,
  columnVisibility: userColumnVisibility,
  defaultOpenAll = false,
  canExpandRow,
  renderExpandedRow,
  expandedRowId,
  onToggleExpand,
}: TeamMonthTableProps<T>) => {
  const allRows = useMemo(() => sections.flatMap((s) => s.rows), [sections]);
  // Explicit user choices only; absent key = default (newest month open, older months closed).
  const [collapseOverrides, setCollapseOverrides] = useState<Record<string, boolean>>({});
  // Sections whose progressive row window the user has opened fully.
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({});

  const showCards = useMediaQuery(MOBILE_CARD_QUERY) && Boolean(mobileCard);

  // Fit to width, same rule as DataTable: only tables that rank their columns
  // (`meta.priority`) auto-hide; priority 3 first, right to left, then 2;
  // priority 1 and Actions never hide. The scroll container is measured, not
  // the table, so hiding a column cannot feed back into the measure.
  // Unmeasured (null) shows every column. The user's explicit choices layer on
  // top exactly like DataTable's controlled `columnVisibility`: `false` hides,
  // `true` pins against auto-fit, `actions` is never hideable.
  const fitsToWidth = columns.some((c) => c.meta?.priority !== undefined);
  const [containerWidth, measureScrollRef] = useContainerWidth();
  const userVisibility = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(userColumnVisibility ?? {}).filter(([id]) => id !== "actions")
      ),
    [userColumnVisibility]
  );
  const autoVisibility = useMemo(() => {
    if (!fitsToWidth || containerWidth === null) return {};
    const fitColumns = columns.flatMap((column): FitColumn[] => {
      const id = resolveFitColumnId(column);
      if (!id || userVisibility[id] === false) return [];
      // A column the user switched on, and the actions column, are never auto-hidden.
      const priority = id === "actions" || userVisibility[id] ? 1 : (column.meta?.priority ?? 1);
      return [{ id, size: column.size ?? DEFAULT_COLUMN_SIZE, priority }];
    });
    return computeAutoVisibility(
      fitColumns,
      containerWidth - (enableRowSelection ? SELECTION_COLUMN_WIDTH : 0)
    );
  }, [fitsToWidth, containerWidth, columns, enableRowSelection, userVisibility]);
  const columnVisibility = useMemo(
    () => ({ ...autoVisibility, ...userVisibility }),
    [autoVisibility, userVisibility]
  );

  const table = useTable({
    features: appFeatures,
    data: allRows,
    columns,
    state: { rowSelection, columnVisibility },
    onRowSelectionChange,
    enableRowSelection,
    enableSorting: false,
    getRowId: getRowIdString,
  });

  // `getPrePaginatedRowModel()` is memoized by TanStack on the data and filter
  // state, so the row model (and this map) keeps its identity across renders
  // that only toggle an accordion section. Keying it on `table` rebuilt the map
  // — and every section's row array — on every render.
  const rowModel = table.getPrePaginatedRowModel();
  const rowsById = useMemo(() => new Map(rowModel.rows.map((row) => [row.id, row])), [rowModel]);

  const toggleSection = useCallback(
    (section: MonthlyTableSection<T>, isCollapsed: boolean) => {
      setCollapseOverrides((prev) => ({ ...prev, [section.key]: !isCollapsed }));
      if (!isCollapsed) {
        // Collapsing resets the progressive window so re-opening stays cheap.
        setExpandedSections((prev) => {
          if (!prev[section.key]) return prev;
          const next = { ...prev };
          delete next[section.key];
          return next;
        });
        if (onSectionCollapse) {
          const ids = section.rows.map(getRowIdString);
          if (ids.length > 0) onSectionCollapse(ids);
        }
      }
    },
    [onSectionCollapse]
  );

  const toggleRowWindow = useCallback((key: string) => {
    setExpandedSections((prev) => {
      if (!prev[key]) return { ...prev, [key]: true };
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);

  const sectionRows = useCallback(
    (section: MonthlyTableSection<T>): AppRow<T>[] =>
      section.rows.flatMap((r) => {
        const row = rowsById.get(getRowIdString(r));
        return row ? [row] : [];
      }),
    [rowsById]
  );

  const isSectionCollapsed = useCallback(
    (section: MonthlyTableSection<T>, index: number) =>
      collapseOverrides[section.key] ?? (!defaultOpenAll && index !== 0),
    [collapseOverrides, defaultOpenAll]
  );

  const expandable = Boolean(canExpandRow && renderExpandedRow && onToggleExpand);

  if (showCards && mobileCard) {
    return (
      <div className="space-y-4">
        {sections.map((section, index) => {
          const collapsed = isSectionCollapsed(section, index);
          const appRows = sectionRows(section);
          const showAll = expandedSections[section.key] ?? false;
          const visibleRows = showAll ? appRows : appRows.slice(0, SECTION_INITIAL_ROWS);
          return (
            <div key={section.key}>
              <button
                type="button"
                aria-expanded={!collapsed}
                onClick={() => toggleSection(section, collapsed)}
                className="hover:bg-table-hover flex w-full cursor-pointer items-center justify-between gap-2 px-4 py-2 text-left transition-colors pointer-coarse:min-h-11"
              >
                <span className="text-foreground flex items-center gap-2 text-xs font-semibold">
                  {collapsed ? (
                    <ChevronRight className="text-muted-foreground h-4 w-4" />
                  ) : (
                    <ChevronDown className="text-muted-foreground h-4 w-4" />
                  )}
                  {section.title}
                </span>
                <span className="text-muted-foreground flex items-center gap-2 text-xs">
                  {section.summary && <span>{section.summary}</span>}
                  {section.pendingLabel && <span>{section.pendingLabel}</span>}
                </span>
              </button>
              {!collapsed && (
                <DataTableCards
                  rows={visibleRows}
                  spec={mobileCard}
                  emptyMessage="No results found."
                  enableRowSelection={enableRowSelection}
                  rowSelectionDisabled={rowSelectionDisabled}
                  allSelected={
                    visibleRows.length > 0 && visibleRows.every((r) => r.getIsSelected())
                  }
                  onToggleAll={
                    enableRowSelection
                      ? (value) => visibleRows.forEach((r) => r.toggleSelected(value))
                      : undefined
                  }
                  canExpandRow={canExpandRow}
                  renderExpandedRow={renderExpandedRow}
                  expandedRowId={expandedRowId}
                  onToggleExpand={onToggleExpand}
                />
              )}
              {!collapsed && appRows.length > SECTION_INITIAL_ROWS && (
                <div key="row-window-toggle" className="px-4 py-2">
                  <button
                    type="button"
                    onClick={() => toggleRowWindow(section.key)}
                    aria-label={
                      showAll
                        ? `Show fewer entries in ${section.title}`
                        : `Show all ${appRows.length} entries in ${section.title}`
                    }
                    className="text-primary hover:text-primary/80 cursor-pointer text-xs font-medium transition-colors pointer-coarse:min-h-11"
                  >
                    {showAll ? "Show fewer entries" : `Show all ${appRows.length} entries`}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  }

  const headerGroup = table.getHeaderGroups()[0];
  // Group rows span every visible data column (the selection cell is separate).
  const dataColumnCount = headerGroup?.headers.length ?? columns.length;
  const expandedColSpan = dataColumnCount + (enableRowSelection ? 1 : 0) + (expandable ? 1 : 0);

  return (
    <div ref={measureScrollRef} className="overflow-x-auto">
      <table className="text-dense w-full">
        <thead>
          <tr className={TABLE_HEAD_ROW_CLASS}>
            {expandable && <th className="w-8" aria-hidden="true" />}
            {enableRowSelection && <th className="w-11" aria-hidden="true" />}
            {headerGroup?.headers.map((header) =>
              header.isPlaceholder ? null : (
                <th
                  key={header.id}
                  scope="col"
                  className={cn(
                    TABLE_HEAD_CELL_CLASS,
                    header.column.id === "actions"
                      ? TABLE_ACTIONS_HEAD_CLASS
                      : TABLE_CELL_FIT_PX_CLASS
                  )}
                  style={
                    header.column.columnDef.size
                      ? header.column.id === "actions"
                        ? { width: header.column.columnDef.size }
                        : isFlexColumn(header.column.id, header.column.columnDef.meta?.flex)
                          ? { minWidth: header.column.columnDef.size }
                          : {
                              width: header.column.columnDef.size,
                              maxWidth: header.column.columnDef.size,
                            }
                      : undefined
                  }
                >
                  <div
                    className={cn(
                      "flex items-center pointer-coarse:min-h-11",
                      header.column.id === "actions" ? "justify-end" : "justify-start"
                    )}
                  >
                    {flexRender(header.column.columnDef.header, header.getContext())}
                  </div>
                </th>
              )
            )}
          </tr>
        </thead>
        {sections.map((section, index) => {
          const collapsed = isSectionCollapsed(section, index);
          const sectionTableRows = sectionRows(section);
          const showAll = expandedSections[section.key] ?? false;
          const visibleRows = showAll
            ? sectionTableRows
            : sectionTableRows.slice(0, SECTION_INITIAL_ROWS);
          const selectedCount = sectionTableRows.filter((r) => r.getIsSelected()).length;
          const allSelected =
            sectionTableRows.length > 0 && selectedCount === sectionTableRows.length;
          const someSelected = selectedCount > 0 && !allSelected;
          return (
            <tbody key={section.key} className={TABLE_BODY_DIVIDER_CLASS}>
              <tr className="bg-muted/30">
                {expandable && <td className="w-8" aria-hidden="true" />}
                {enableRowSelection && (
                  <td
                    className={cn("w-11 py-2.5 pr-2 pl-5 align-middle", TABLE_CHECKBOX_HIT_CLASS)}
                  >
                    <Checkbox
                      checked={allSelected ? true : someSelected ? "indeterminate" : false}
                      onCheckedChange={() =>
                        sectionTableRows.forEach((r) => r.toggleSelected(!allSelected))
                      }
                      aria-label={`Select all in ${section.title}`}
                      disabled={collapsed || rowSelectionDisabled}
                    />
                  </td>
                )}
                <th
                  scope="rowgroup"
                  colSpan={dataColumnCount}
                  className="px-3 py-2.5 text-left font-normal"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      aria-expanded={!collapsed}
                      onClick={() => toggleSection(section, collapsed)}
                      className="text-foreground hover:text-primary inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold transition-colors pointer-coarse:min-h-11"
                    >
                      {collapsed ? (
                        <ChevronRight className="text-muted-foreground h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="text-muted-foreground h-3.5 w-3.5" />
                      )}
                      <span>{section.title}</span>
                    </button>
                    <span className="text-muted-foreground flex items-center gap-2 text-xs tabular-nums">
                      {section.summary && <span>{section.summary}</span>}
                      {section.pendingLabel && (
                        <span className="text-tone-warning-text font-medium">
                          {section.pendingLabel}
                        </span>
                      )}
                    </span>
                  </div>
                </th>
              </tr>
              {!collapsed &&
                visibleRows.map((row) => {
                  const isSelected = enableRowSelection ? row.getIsSelected() : false;
                  const rowExpandable = expandable && canExpandRow!(row.original);
                  const isExpanded = rowExpandable && row.id === expandedRowId;
                  return (
                    <React.Fragment key={row.id}>
                      <tr
                        data-state={isSelected ? "selected" : undefined}
                        className={cn(
                          "group/row transition-colors",
                          isSelected && "bg-primary/10",
                          isExpanded && "bg-muted/40",
                          getRowClassName ? getRowClassName(row.original) : "hover:bg-table-hover"
                        )}
                      >
                        {expandable && (
                          <td className="w-8 py-3 align-middle">
                            {rowExpandable && (
                              <button
                                type="button"
                                aria-expanded={isExpanded}
                                aria-label={isExpanded ? "Collapse blocks" : "Expand blocks"}
                                onClick={() => onToggleExpand!(row.id)}
                                className="text-muted-foreground hover:text-foreground inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded transition-colors"
                              >
                                {isExpanded ? (
                                  <ChevronDown className="h-3.5 w-3.5" />
                                ) : (
                                  <ChevronRight className="h-3.5 w-3.5" />
                                )}
                              </button>
                            )}
                          </td>
                        )}
                        {enableRowSelection && (
                          <td
                            className={cn(
                              "w-11 py-3 pr-2 pl-5 align-middle",
                              TABLE_CHECKBOX_HIT_CLASS
                            )}
                          >
                            <Checkbox
                              checked={isSelected}
                              onCheckedChange={(value) => row.toggleSelected(Boolean(value))}
                              aria-label="Select row"
                              disabled={rowSelectionDisabled}
                            />
                          </td>
                        )}
                        {row.getVisibleCells().map((cell) =>
                          cell.column.id === "actions" ? (
                            <td
                              key={cell.id}
                              className={cn(TABLE_BODY_CELL_CLASS, TABLE_ACTIONS_CELL_CLASS)}
                              style={
                                cell.column.columnDef.size
                                  ? { width: cell.column.columnDef.size }
                                  : undefined
                              }
                            >
                              {flexRender(cell.column.columnDef.cell, cell.getContext())}
                            </td>
                          ) : (
                            <td
                              key={cell.id}
                              className={cn(TABLE_BODY_CELL_CLASS, TABLE_CELL_FIT_PX_CLASS)}
                              title={
                                cell.column.columnDef.meta?.truncate
                                  ? cellTitle(cell.getValue())
                                  : undefined
                              }
                              style={
                                cell.column.columnDef.size
                                  ? isFlexColumn(cell.column.id, cell.column.columnDef.meta?.flex)
                                    ? { minWidth: cell.column.columnDef.size }
                                    : {
                                        width: cell.column.columnDef.size,
                                        maxWidth: cell.column.columnDef.size,
                                      }
                                  : undefined
                              }
                            >
                              {cell.column.columnDef.meta?.truncate ? (
                                <span
                                  className="block truncate"
                                  style={{
                                    maxWidth: cell.column.columnDef.size ?? 150,
                                  }}
                                >
                                  {flexRender(cell.column.columnDef.cell, cell.getContext())}
                                </span>
                              ) : (
                                flexRender(cell.column.columnDef.cell, cell.getContext())
                              )}
                            </td>
                          )
                        )}
                      </tr>
                      {isExpanded && renderExpandedRow && (
                        <tr className="bg-muted/30">
                          <td colSpan={expandedColSpan} className="px-4 py-3">
                            {renderExpandedRow(row.original)}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              {!collapsed && sectionTableRows.length > SECTION_INITIAL_ROWS && (
                <tr key="row-window-toggle">
                  <td colSpan={expandedColSpan} className="px-3 py-2 text-center">
                    <button
                      type="button"
                      onClick={() => toggleRowWindow(section.key)}
                      aria-label={
                        showAll
                          ? `Show fewer entries in ${section.title}`
                          : `Show all ${sectionTableRows.length} entries in ${section.title}`
                      }
                      className="text-primary hover:text-primary/80 cursor-pointer text-xs font-medium transition-colors pointer-coarse:min-h-11"
                    >
                      {showAll
                        ? "Show fewer entries"
                        : `Show all ${sectionTableRows.length} entries`}
                    </button>
                  </td>
                </tr>
              )}
            </tbody>
          );
        })}
      </table>
    </div>
  );
};

import React, { useMemo } from "react";
import {
  useTable,
  flexRender,
  type SortingState,
  type RowSelectionState,
  type OnChangeFn,
  type ColumnVisibilityState,
  type RowData,
  type Updater,
} from "@tanstack/react-table";
import { appFeatures, type AppCell, type AppColumnDef, type AppRow } from "./tableTypes";
import { pillOffsetForEntry } from "./tableColumnHelpers";
import {
  TABLE_ACTIONS_CELL_CLASS,
  TABLE_ACTIONS_HEAD_CLASS,
  TABLE_BODY_CELL_CLASS,
  TABLE_CHECKBOX_HIT_CLASS,
  TABLE_HEAD_CELL_CHECKBOX_CLASS,
  TABLE_HEAD_CELL_CLASS,
  TABLE_HEAD_ROW_CLASS,
} from "./tableStyles";
import { Button } from "./button";
import { Checkbox } from "./checkbox";
import { FilterToolbar } from "./FilterToolbar";
import { SearchField } from "./SearchField";
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  CornerDownRight,
  ChevronsRight,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Search,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { ColumnVisibilityMenu, type ColumnVisibilityMenuProps } from "./ColumnVisibilityMenu";
import { EmptyState } from "./EmptyState";
import { RowActionsPill } from "./RowActionsPill";
import { DataTableCards, MOBILE_CARD_QUERY, type DataTableCardSpec } from "./DataTableCards";
import {
  clearStoredColumnVisibility,
  defaultColumnOverride,
  readStoredColumnOverride,
  writeStoredColumnOverride,
  writeStoredColumnVisibility,
} from "./columnVisibilityStorage";
import { computeAutoVisibility, resolveFitColumnId, type FitColumn } from "./columnFit";
import { useContainerWidth } from "./useContainerWidth";

/** The actions column is never user-hideable; drop any persisted or emitted `actions` key. */
const withoutActions = (visibility: ColumnVisibilityState): ColumnVisibilityState =>
  Object.fromEntries(Object.entries(visibility).filter(([id]) => id !== "actions"));

/** Rendered width of the selection checkbox column (`w-10` plus cell padding: 48-53px measured). */
const SELECTION_COLUMN_WIDTH = 52;
/** TanStack's default column size, for defs that set none. */
const DEFAULT_COLUMN_SIZE = 150;

/** A column that absorbs the table's spare width instead of holding a fixed one. */
const isFlexColumn = (id: string, flex: boolean | undefined) => id === "description" || !!flex;

/** Full text for a truncated cell's tooltip; non-text values get none. */
const cellTitle = (value: unknown) =>
  typeof value === "string" || typeof value === "number" ? String(value) : undefined;

/** Search and paging owned by the server: `data` is one already-filtered page
 * (`pageSize` rows at most), so the table neither filters nor slices it. */
export interface DataTableServerMode {
  search: string;
  onSearchChange: (value: string) => void;
  /** 1-based page number. */
  page: number;
  /** Total matching rows across every page. */
  total: number;
  onPageChange: (page: number) => void;
  /** Opt-in server ordering: a column id, "-" prefixed for descending. Sortable
   * columns report clicks to `onToggle` and rows stay in the order given. */
  sort?: { ordering: string | undefined; onToggle: (columnId: string) => void };
}

interface DataTableProps<TData extends RowData> {
  columns: AppColumnDef<TData, unknown>[];
  data: TData[];
  server?: DataTableServerMode;
  /** Column path(s) the global search matches. Nested paths use dot notation
   * ("user.username"); an array matches ANY listed path. Omit to search every
   * primitive cell value. */
  searchColumn?: string | string[];
  searchPlaceholder?: string;
  /** Seeds the search box once on mount (e.g. from a ?q= deep link). */
  initialSearch?: string;
  enableRowSelection?: boolean;
  /** Keep selection column geometry while temporarily preventing selection. */
  rowSelectionDisabled?: boolean;
  rowSelection?: RowSelectionState;
  onRowSelectionChange?: OnChangeFn<RowSelectionState>;
  getRowClassName?: (row: TData) => string;
  pageSize?: number;
  onRowMouseEnter?: (row: TData) => void;
  onRowMouseLeave?: (row: TData) => void;
  onRowClick?: (row: TData) => void;
  emptyMessage?: string;
  /** Optional CTA rendered inside the empty state (table and mobile-card layouts). */
  emptyStateAction?: React.ReactNode;
  enableColumnVisibility?: boolean;
  columnVisibility?: Record<string, boolean>;
  defaultColumnVisibility?: Record<string, boolean>;
  onColumnVisibilityChange?: (visibility: Record<string, boolean>) => void;
  storageKey?: string;
  getRowId?: (row: TData, index: number) => string;
  /** Extra toolbar controls (e.g. a filter Chip) rendered between the search and Columns. */
  toolbarActions?: React.ReactNode;
  /** Opt-in phone layout: below 768px each row renders as a card built from these column ids. */
  mobileCard?: DataTableCardSpec;
  /** Omit outer bordered rounded container when nested flush inside an accordion or card. */
  embedded?: boolean;
  /** Set false to hide the Columns visibility menu even when fitsToWidth or enableColumnVisibility is active. */
  showColumnsMenu?: boolean;
  /** Set false to render plain (non-sortable) headers: no sort buttons, no aria-sort. Default true. */
  enableSorting?: boolean;
  /** Opt-in Columns-menu trigger styling forwarded to ColumnVisibilityMenu; defaults unchanged. */
  columnsMenuProps?: Partial<
    Pick<ColumnVisibilityMenuProps<RowData>, "size" | "icon" | "className">
  >;
  /** Opt-in custom toolbar renderer receiving the Columns menu node. */
  renderToolbar?: (columnsMenu: React.ReactNode) => React.ReactNode;
  /** Opt-in table footer (`<tfoot>`) rendered below `<tbody>` when rows exist. */
  tableFooter?: React.ReactNode;
  /** Called after the user changes page (e.g. to clear page-scoped selection). */
  onPageChange?: (pageIndex: number) => void;
  /** Opt-in grouped-by-day presentation (collapses multi-row groups with flat singletons). */
  grouped?: {
    getGroupKey: (row: TData) => string;
    getGroupLabel?: (rows: AppRow<TData>[]) => string;
    isGroupDefaultExpanded?: (rows: AppRow<TData>[]) => boolean;
    renderGroupRow: (ctx: {
      key: string;
      rows: AppRow<TData>[];
      isExpanded: boolean;
      toggle: () => void;
      colSpan: number;
      checkboxCell: React.ReactNode;
    }) => React.ReactNode;
  };
}

/** Server-sorted columns are read out by their header text; the rest keep the column id. */
const sortButtonName = (
  column: { id: string; columnDef: { header?: unknown } },
  serverSorted: boolean
) => {
  const { header } = column.columnDef;
  return `Sort by ${serverSorted && typeof header === "string" ? header : column.id}`;
};

// fallow-ignore-next-line complexity
export const DataTable = function DataTable<TData extends RowData>({
  columns,
  data,
  server,
  searchColumn,
  searchPlaceholder = "Search...",
  initialSearch,
  enableRowSelection,
  rowSelectionDisabled = false,
  rowSelection,
  onRowSelectionChange,
  getRowClassName,
  pageSize = 50,
  onRowMouseEnter,
  onRowMouseLeave,
  onRowClick,
  emptyMessage = "No results found.",
  emptyStateAction,
  enableColumnVisibility = false,
  columnVisibility: externalColumnVisibility,
  defaultColumnVisibility,
  onColumnVisibilityChange,
  storageKey,
  mobileCard,
  getRowId,
  toolbarActions,
  embedded = false,
  showColumnsMenu: showColumnsMenuProp = true,
  enableSorting = true,
  columnsMenuProps,
  renderToolbar,
  tableFooter,
  onPageChange,
  grouped,
}: DataTableProps<TData>) {
  const [sorting, setSorting] = React.useState<SortingState>([]);
  const [globalFilter, setGlobalFilter] = React.useState(initialSearch ?? "");
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const [showLeftShadow, setShowLeftShadow] = React.useState(false);
  const [showRightShadow, setShowRightShadow] = React.useState(false);

  // The user's own column choices: explicit Columns-menu toggles (persisted as a
  // v2 override under `storageKey`) plus the hidden entries of
  // `defaultColumnVisibility` and of a legacy v1 map. A `true` here pins a column
  // against auto-fit, so only an explicit toggle may write one. A controlled
  // `columnVisibility` prop is taken as-is: its caller owns that rule.
  const [internalColumnVisibility, setInternalColumnVisibility] = React.useState<
    Record<string, boolean>
  >(() => readStoredColumnOverride(storageKey, defaultColumnVisibility));

  const userVisibility = React.useMemo(
    () => withoutActions(externalColumnVisibility ?? internalColumnVisibility),
    [externalColumnVisibility, internalColumnVisibility]
  );

  // Fine pointers get the floating pill; coarse pointers (and environments without matchMedia) keep the column.
  const showCards = useMediaQuery(MOBILE_CARD_QUERY) && Boolean(mobileCard);
  const isFinePointer = useMediaQuery("(pointer: fine)");
  const actionsInPill =
    isFinePointer && columns.some((c) => c.id === "actions" && c.meta?.actionsDisplay !== "column");

  // Fit to width: only tables that rank their columns (`meta.priority`) auto-hide.
  // The scroll container is measured, not the table, so hiding a column cannot
  // feed back into the measure. Unmeasured (null) shows every column.
  // Approximation: the table is `table-auto`, so a rendered column is as wide as
  // its content needs (at least its min-content); the fit compares the summed
  // `size` hints with the container, not the real rendered widths. A table whose
  // content is wider than its hints still scrolls rather than clipping.
  const fitsToWidth = columns.some((c) => c.meta?.priority !== undefined);
  const [containerWidth, measureScrollRef] = useContainerWidth();
  const setScrollRef = React.useCallback(
    (element: HTMLDivElement | null) => {
      scrollRef.current = element;
      measureScrollRef(element);
    },
    [measureScrollRef]
  );
  const autoVisibility = React.useMemo<ColumnVisibilityState>(() => {
    if (!fitsToWidth || containerWidth === null) return {};
    const fitColumns = columns.flatMap((column): FitColumn[] => {
      const id = resolveFitColumnId(column);
      if (!id || userVisibility[id] === false) return [];
      if (id === "actions" && actionsInPill) return [];
      // A column the user switched on, and the actions column, are never auto-hidden.
      const priority = id === "actions" || userVisibility[id] ? 1 : (column.meta?.priority ?? 1);
      return [{ id, size: column.size ?? DEFAULT_COLUMN_SIZE, priority }];
    });
    const available = containerWidth - (enableRowSelection ? SELECTION_COLUMN_WIDTH : 0);
    return computeAutoVisibility(fitColumns, available);
  }, [fitsToWidth, containerWidth, columns, userVisibility, actionsInPill, enableRowSelection]);

  const columnVisibility = React.useMemo(
    () => withoutActions({ ...autoVisibility, ...userVisibility }),
    [autoVisibility, userVisibility]
  );

  const commitUserVisibility = React.useCallback(
    (next: ColumnVisibilityState) => {
      if (onColumnVisibilityChange) {
        onColumnVisibilityChange(next);
      } else {
        setInternalColumnVisibility(next);
      }
    },
    [onColumnVisibilityChange]
  );

  const handleColumnVisibilityChange = React.useCallback(
    (updaterOrValue: Updater<ColumnVisibilityState>) => {
      const next =
        typeof updaterOrValue === "function" ? updaterOrValue(columnVisibility) : updaterOrValue;
      // Persist only what the user changed, so auto-hidden columns stay automatic.
      const changed = Object.fromEntries(
        Object.entries(next).filter(([id, visible]) => visible !== (columnVisibility[id] ?? true))
      );
      const newVisibility = withoutActions({ ...userVisibility, ...changed });
      commitUserVisibility(newVisibility);
      // A controlled table (`onColumnVisibilityChange`) persists through its owner.
      // Otherwise only an auto-fit table needs the v2 "explicit choice" meaning;
      // every other table keeps writing the v1 map it always wrote.
      if (!onColumnVisibilityChange) {
        (fitsToWidth ? writeStoredColumnOverride : writeStoredColumnVisibility)(
          storageKey,
          newVisibility
        );
      }
    },
    [
      commitUserVisibility,
      onColumnVisibilityChange,
      storageKey,
      columnVisibility,
      userVisibility,
      fitsToWidth,
    ]
  );

  // Reset drops the user's choices: the page default plus auto-fit again.
  const resetColumnVisibility = React.useCallback(() => {
    commitUserVisibility(defaultColumnOverride(defaultColumnVisibility));
    clearStoredColumnVisibility(storageKey);
  }, [commitUserVisibility, defaultColumnVisibility, storageKey]);

  // Key on the joined value: an inline array literal is a fresh identity each render.
  const searchKey = Array.isArray(searchColumn) ? searchColumn.join(" ") : (searchColumn ?? "");
  const searchPaths = React.useMemo(
    () => (Array.isArray(searchColumn) ? searchColumn : searchColumn ? [searchColumn] : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- searchKey is the stable identity of searchColumn
    [searchKey]
  );

  const globalFilterFn = React.useCallback(
    // fallow-ignore-next-line complexity
    (row: AppRow<TData>, _columnId: string, filterValue: unknown) => {
      const needle = String(filterValue ?? "")
        .trim()
        .toLowerCase();
      if (!needle) return true;

      if (searchPaths.length > 0) {
        return searchPaths.some((path) => {
          // Handle nested paths like "user.username"
          let value: unknown = row.original;
          for (const key of path.split(".")) {
            value = (value as Record<string, unknown>)?.[key];
            if (value === undefined || value === null) break;
          }
          return String(value ?? "")
            .toLowerCase()
            .includes(needle);
        });
      }

      // fallow-ignore-next-line complexity
      return row.getAllCells().some((cell: AppCell<TData, unknown>) => {
        const value = cell.getValue();
        // Skip complex objects/arrays to avoid "[Object object]" strings
        if (value === null || value === undefined) return false;
        if (typeof value === "object") return false;
        if (Array.isArray(value)) return false;
        return String(value).toLowerCase().includes(needle);
      });
    },
    [searchPaths]
  );

  const serverOrdering = server?.sort?.ordering;
  const activeSorting = React.useMemo<SortingState>(() => {
    if (!server) return sorting;
    if (!serverOrdering) return [];
    const desc = serverOrdering.startsWith("-");
    return [{ id: desc ? serverOrdering.slice(1) : serverOrdering, desc }];
  }, [server, serverOrdering, sorting]);

  const table = useTable({
    features: appFeatures,
    data,
    columns,
    state: {
      sorting: activeSorting,
      globalFilter: server ? "" : globalFilter,
      rowSelection,
      columnVisibility,
    },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    onRowSelectionChange,
    onColumnVisibilityChange: handleColumnVisibilityChange,
    globalFilterFn,
    enableRowSelection,
    enableHiding: true,
    // Server mode never sorts the page on screen, which would imply the whole
    // result set is sorted; it offers sorting only through `server.sort`.
    enableSorting: enableSorting && (!server || Boolean(server.sort)),
    manualSorting: Boolean(server),
    getRowId,
    initialState: { pagination: { pageIndex: 0, pageSize } },
  });

  const [expandedGroups, setExpandedGroups] = React.useState<Record<string, boolean>>({});
  const toggleGroup = React.useCallback((key: string, defaultExpanded = false) => {
    setExpandedGroups((prev) => ({
      ...prev,
      [key]: !(prev[key] ?? defaultExpanded),
    }));
  }, []);

  React.useEffect(() => {
    if (table.state.pagination.pageSize !== pageSize) table.setPageSize(pageSize);
  }, [table, pageSize]);

  const sortedRowsForGrouping = grouped ? table.getSortedRowModel().rows : null;
  const groupedPages = useMemo(() => {
    if (!grouped || !sortedRowsForGrouping) return null;
    const map = new Map<string, AppRow<TData>[]>();
    for (const row of sortedRowsForGrouping) {
      const k = grouped.getGroupKey(row.original);
      const bucket = map.get(k);
      if (bucket) bucket.push(row);
      else map.set(k, [row]);
    }
    const groups = Array.from(map.entries()).map(([key, groupRows]) => ({
      key,
      rows: groupRows,
    }));
    const limit = Math.max(1, pageSize);
    const pages: { key: string; rows: AppRow<TData>[] }[][] = [];
    let cur: { key: string; rows: AppRow<TData>[] }[] = [];
    let curCount = 0;
    for (const g of groups) {
      if (cur.length > 0 && curCount + g.rows.length > limit) {
        pages.push(cur);
        cur = [g];
        curCount = g.rows.length;
      } else {
        cur.push(g);
        curCount += g.rows.length;
      }
    }
    if (cur.length > 0) pages.push(cur);
    return pages;
  }, [grouped, sortedRowsForGrouping, pageSize]);

  const rawPageIndex = server ? server.page - 1 : table.state.pagination.pageIndex;
  const clampedGroupedPageIndex = groupedPages
    ? Math.min(rawPageIndex, Math.max(0, groupedPages.length - 1))
    : rawPageIndex;
  const currentPageGroups = groupedPages ? (groupedPages[clampedGroupedPageIndex] ?? []) : null;
  const rows = currentPageGroups
    ? currentPageGroups.flatMap((g) => g.rows)
    : table.getRowModel().rows;

  // Entry-anchored like the mockup, clamped to the table's scroll container
  // (which clips the pill BEFORE the viewport — the card edge is ~50px inside
  // it in the admin shell). The hovered row + entry x are remembered so the
  // scroll listener can re-clamp while the row slides under the fixed offset.
  const pillEntryRef = React.useRef<{ row: HTMLTableRowElement; clientX: number } | null>(null);
  const applyPillOffset = React.useCallback((row: HTMLTableRowElement, clientX: number) => {
    const rect = row.getBoundingClientRect();
    const pill = row.querySelector<HTMLElement>('[role="toolbar"][aria-label="Row actions"]');
    const pillWidth = pill?.getBoundingClientRect().width ?? 280;
    const clip = scrollRef.current?.getBoundingClientRect();
    row.style.setProperty(
      "--row-pill-offset",
      pillOffsetForEntry(
        clientX,
        rect,
        pillWidth,
        window.innerWidth,
        clip ? { left: clip.left, right: clip.right } : undefined
      )
    );
  }, []);

  // Memoize rendered rows; recompute when the row model, selection, OR column
  // visibility changes. `rows` reference is stable across pure selection and
  // pure visibility changes (data/sort/filter unchanged), so `rowSelection` and
  // `columnVisibility` MUST be in deps or checkboxes stay stale and hidden
  // columns stay visible until a page refresh.
  // The exhaustive-deps linter falsely flags these as "unnecessary" because it
  // cannot see through TanStack's row.getIsSelected() / row.getVisibleCells()
  // closures.
  const totalCols = columns.length + (enableRowSelection ? 1 : 0);

  const renderLeafRow = (row: AppRow<TData>, isChild = false, isLastChild = false) => {
    const isSelected = enableRowSelection ? row.getIsSelected() : false;
    return (
      <tr
        key={row.id}
        data-state={isSelected ? "selected" : undefined}
        data-group-child={isChild ? "true" : undefined}
        data-group-last={isChild && isLastChild ? "true" : undefined}
        className={cn(
          "group/row focus-visible:ring-ring/60 transition-colors focus-visible:ring-2 focus-visible:outline-hidden focus-visible:ring-inset",
          isChild && "bg-muted/25",
          isChild && isLastChild && "border-border border-b",
          isSelected && "bg-primary/10",
          onRowClick && "cursor-pointer",
          getRowClassName ? getRowClassName(row.original) : "hover:bg-table-hover"
        )}
        tabIndex={onRowClick ? 0 : undefined}
        onMouseEnter={(event) => {
          if (actionsInPill) {
            pillEntryRef.current = { row: event.currentTarget, clientX: event.clientX };
            applyPillOffset(event.currentTarget, event.clientX);
          }
          onRowMouseEnter?.(row.original);
        }}
        onMouseLeave={() => {
          pillEntryRef.current = null;
          onRowMouseLeave?.(row.original);
        }}
        onClick={() => onRowClick?.(row.original)}
        onKeyDown={(event) => {
          // Keys pressed on a checkbox or action button bubble here; only the row itself activates.
          if (event.target !== event.currentTarget) return;
          if (onRowClick && (event.key === "Enter" || event.key === " ")) {
            event.preventDefault();
            onRowClick(row.original);
          }
        }}
      >
        {enableRowSelection && (
          <td
            className={cn(
              "w-10 px-3 py-2.5 text-center align-middle",
              TABLE_CHECKBOX_HIT_CLASS,
              isChild && "border-l-primary/40 border-l-2"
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
        {row.getVisibleCells().map((cell, cellIndex) => {
          if (cell.column.id === "actions" && actionsInPill) {
            return (
              <td key={cell.id} className="relative w-0 px-0 py-0 align-middle">
                <RowActionsPill>
                  {flexRender(cell.column.columnDef.cell, cell.getContext())}
                </RowActionsPill>
              </td>
            );
          }

          const renderedContent = cell.column.columnDef.meta?.truncate ? (
            <span
              className="block min-w-0 truncate"
              style={{ maxWidth: cell.column.columnDef.size ?? DEFAULT_COLUMN_SIZE }}
            >
              {flexRender(cell.column.columnDef.cell, cell.getContext())}
            </span>
          ) : (
            flexRender(cell.column.columnDef.cell, cell.getContext())
          );

          return (
            <td
              key={cell.id}
              className={cn(
                TABLE_BODY_CELL_CLASS,
                cell.column.id === "actions" && TABLE_ACTIONS_CELL_CLASS,
                isChild &&
                  !enableRowSelection &&
                  cellIndex === 0 &&
                  "border-l-primary/40 border-l-2"
              )}
              title={cell.column.columnDef.meta?.truncate ? cellTitle(cell.getValue()) : undefined}
              style={
                cell.column.columnDef.size
                  ? cell.column.id === "actions"
                    ? { width: cell.column.columnDef.size }
                    : isFlexColumn(cell.column.id, cell.column.columnDef.meta?.flex)
                      ? { minWidth: cell.column.columnDef.size }
                      : {
                          width: cell.column.columnDef.size,
                          maxWidth: cell.column.columnDef.size,
                        }
                  : undefined
              }
            >
              {isChild && cellIndex === 0 ? (
                <div className="flex min-w-0 items-center gap-2 pl-4">
                  <CornerDownRight
                    className="text-primary/65 h-3.5 w-3.5 shrink-0"
                    aria-hidden="true"
                  />
                  {renderedContent}
                </div>
              ) : (
                renderedContent
              )}
            </td>
          );
        })}
      </tr>
    );
  };

  /* eslint-disable react-hooks/exhaustive-deps */
  const renderedRows = useMemo(() => {
    if (grouped && currentPageGroups) {
      return currentPageGroups.flatMap((group) => {
        if (group.rows.length === 1) {
          return [renderLeafRow(group.rows[0])];
        }
        const defaultExpanded = grouped.isGroupDefaultExpanded
          ? grouped.isGroupDefaultExpanded(group.rows)
          : false;
        const isExpanded = expandedGroups[group.key] ?? defaultExpanded;
        const selectedCount = enableRowSelection
          ? group.rows.filter((r) => r.getIsSelected()).length
          : 0;
        const allGroupSelected = selectedCount > 0 && selectedCount === group.rows.length;
        const someGroupSelected = selectedCount > 0 && selectedCount < group.rows.length;
        const groupLabel = grouped.getGroupLabel ? grouped.getGroupLabel(group.rows) : group.key;
        const checkboxCell = enableRowSelection ? (
          <td
            className={cn(
              "w-10 px-3 py-2.5 text-center align-middle",
              TABLE_CHECKBOX_HIT_CLASS,
              isExpanded && "border-l-primary/60 border-l-2"
            )}
          >
            <Checkbox
              checked={allGroupSelected ? true : someGroupSelected ? "indeterminate" : false}
              onCheckedChange={(value) => {
                const next = Boolean(value);
                for (const r of group.rows) r.toggleSelected(next);
              }}
              aria-label={`Select all ${group.rows.length} entries in ${groupLabel}`}
              disabled={rowSelectionDisabled}
            />
          </td>
        ) : null;

        const summary = grouped.renderGroupRow({
          key: group.key,
          rows: group.rows,
          isExpanded,
          toggle: () => toggleGroup(group.key, defaultExpanded),
          colSpan: totalCols - (enableRowSelection ? 1 : 0),
          checkboxCell,
        });

        return isExpanded
          ? [
              summary,
              ...group.rows.map((r, idx) => renderLeafRow(r, true, idx === group.rows.length - 1)),
            ]
          : [summary];
      });
    }
    return rows.map((row) => renderLeafRow(row));
  }, [
    rows,
    grouped,
    currentPageGroups,
    expandedGroups,
    toggleGroup,
    rowSelection,
    rowSelectionDisabled,
    columnVisibility,
    columns,
    getRowClassName,
    onRowMouseEnter,
    onRowMouseLeave,
    onRowClick,
    enableRowSelection,
    actionsInPill,
    applyPillOffset,
    totalCols,
  ]);
  /* eslint-enable react-hooks/exhaustive-deps */

  const updateScrollShadows = React.useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setShowLeftShadow(el.scrollLeft > 8);
    setShowRightShadow(el.scrollLeft + el.clientWidth < el.scrollWidth - 8);
    // The pill is row-anchored: a scrolled row would carry it under the
    // container's clip edge. Re-clamp it to the entry point's x.
    const entry = pillEntryRef.current;
    if (entry) applyPillOffset(entry.row, entry.clientX);
  }, [applyPillOffset]);

  React.useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    updateScrollShadows();
    el.addEventListener("scroll", updateScrollShadows, { passive: true });
    const ro = new ResizeObserver(updateScrollShadows);
    ro.observe(el);
    // The table can narrow (auto-hidden column) while its container keeps its size.
    const table = el.querySelector("table");
    if (table) ro.observe(table);
    return () => {
      el.removeEventListener("scroll", updateScrollShadows);
      ro.disconnect();
    };
  }, [updateScrollShadows]);

  const showColumnsMenu = showColumnsMenuProp && (enableColumnVisibility || fitsToWidth);

  const totalRows = server ? server.total : table.getFilteredRowModel().rows.length;
  const pageCount = groupedPages
    ? Math.max(1, groupedPages.length)
    : server
      ? Math.max(1, Math.ceil(server.total / pageSize))
      : table.getPageCount();
  const pageIndex = groupedPages ? clampedGroupedPageIndex : rawPageIndex;
  const canPrevious = pageIndex > 0;
  const canNext = pageIndex < pageCount - 1;
  const goToPage = (index: number) => {
    if (server) server.onPageChange(index + 1);
    else table.setPageIndex(index);
    onPageChange?.(index);
  };

  const columnsMenuNode = showColumnsMenu ? (
    <ColumnVisibilityMenu
      columns={columns}
      visibility={columnVisibility}
      onVisibilityChange={(v) => handleColumnVisibilityChange(v)}
      onReset={resetColumnVisibility}
      {...columnsMenuProps}
    />
  ) : null;

  const allPageRowsSelected = rows.length > 0 && rows.every((r) => r.getIsSelected());
  const toggleAllCurrentPageRows = (value: boolean) => {
    if (grouped) {
      for (const r of rows) r.toggleSelected(value);
    } else {
      table.toggleAllPageRowsSelected(value);
    }
  };

  return (
    // Flush in a card, the toolbar's own border separates it from the head; no gap.
    <div className={embedded ? undefined : "space-y-4"}>
      {renderToolbar
        ? renderToolbar(columnsMenuNode)
        : (searchPaths.length > 0 || showColumnsMenu || toolbarActions) && (
            <FilterToolbar className={embedded ? "border-line-subtle border-b px-4 py-3" : "pb-1"}>
              {searchPaths.length > 0 && (
                <FilterToolbar.Search>
                  <SearchField
                    placeholder={searchPlaceholder}
                    value={server ? server.search : globalFilter}
                    onChange={server ? server.onSearchChange : setGlobalFilter}
                    aria-label={searchPlaceholder.replace(/[.…\s]+$/, "")}
                  />
                </FilterToolbar.Search>
              )}
              {toolbarActions}
              {columnsMenuNode}
            </FilterToolbar>
          )}

      {/* Bordered table card: scroll region + attached result footer, so the
      count never floats detached below the table. */}
      <div
        className={
          embedded
            ? "overflow-hidden"
            : "border-border bg-background/20 overflow-hidden rounded-xl border"
        }
      >
        {showCards && mobileCard ? (
          <DataTableCards
            rows={rows}
            spec={mobileCard}
            emptyMessage={emptyMessage}
            emptyStateAction={emptyStateAction}
            enableRowSelection={enableRowSelection}
            rowSelectionDisabled={rowSelectionDisabled}
            allSelected={allPageRowsSelected}
            onToggleAll={toggleAllCurrentPageRows}
            onRowClick={onRowClick}
          />
        ) : (
          <div className="relative">
            {showLeftShadow && (
              <div className="from-card pointer-events-none absolute inset-y-0 left-0 z-10 w-8 rounded-l-md bg-linear-to-r to-transparent" />
            )}
            {showRightShadow && (
              <div className="from-card pointer-events-none absolute inset-y-0 right-0 z-10 w-8 rounded-r-md bg-linear-to-l to-transparent" />
            )}
            <div ref={setScrollRef} className="overflow-x-auto">
              {/* `table-auto` (no `min-w-max`): every cell keeps its min-content, so
              nothing spills; the table scrolls only when that truly exceeds the
              container. Column `size` stays a width hint on the cells. */}
              <table
                className={cn(
                  "w-full text-xs",
                  // The card's 16px gutter; an actions pill has a zero-width cell to leave alone.
                  embedded && "[&_tr>*:first-child]:pl-4",
                  embedded && !actionsInPill && "[&_tr>*:last-child]:pr-4"
                )}
              >
                <thead>
                  <tr className={TABLE_HEAD_ROW_CLASS}>
                    {enableRowSelection && (
                      <th className={TABLE_HEAD_CELL_CHECKBOX_CLASS}>
                        <Checkbox
                          checked={allPageRowsSelected}
                          onCheckedChange={(value) => toggleAllCurrentPageRows(Boolean(value))}
                          aria-label="Select all rows on this page"
                          disabled={rowSelectionDisabled}
                        />
                      </th>
                    )}
                    {table.getHeaderGroups().flatMap((hg) =>
                      // fallow-ignore-next-line complexity
                      hg.headers.map((header) =>
                        header.column.id === "actions" && actionsInPill ? (
                          <th key={header.id} className="w-0 px-0 py-0" aria-hidden="true" />
                        ) : (
                          <th
                            key={header.id}
                            className={cn(
                              TABLE_HEAD_CELL_CLASS,
                              header.column.id === "actions" && TABLE_ACTIONS_HEAD_CLASS
                            )}
                            style={
                              header.column.columnDef.size
                                ? header.column.id === "actions"
                                  ? { width: header.column.columnDef.size }
                                  : isFlexColumn(
                                        header.column.id,
                                        header.column.columnDef.meta?.flex
                                      )
                                    ? { minWidth: header.column.columnDef.size }
                                    : {
                                        width: header.column.columnDef.size,
                                        maxWidth: header.column.columnDef.size,
                                      }
                                : undefined
                            }
                            aria-sort={
                              header.column.getCanSort()
                                ? header.column.getIsSorted() === "asc"
                                  ? "ascending"
                                  : header.column.getIsSorted() === "desc"
                                    ? "descending"
                                    : "none"
                                : undefined
                            }
                          >
                            {header.isPlaceholder ? null : header.column.getCanSort() ? (
                              <button
                                type="button"
                                className="focus-visible:ring-focus -my-1 flex min-h-6 items-center gap-1 rounded-sm transition-colors hover:opacity-80 focus-visible:ring-2 focus-visible:outline-hidden pointer-coarse:my-0 pointer-coarse:min-h-11"
                                onClick={
                                  server?.sort
                                    ? () => server.sort?.onToggle(header.column.id)
                                    : header.column.getToggleSortingHandler()
                                }
                                aria-label={sortButtonName(header.column, Boolean(server))}
                                title={sortButtonName(header.column, Boolean(server))}
                              >
                                {flexRender(header.column.columnDef.header, header.getContext())}
                                <span className="ml-0.5 shrink-0">
                                  {header.column.getIsSorted() === "asc" ? (
                                    <ArrowUp className="h-3 w-3" />
                                  ) : header.column.getIsSorted() === "desc" ? (
                                    <ArrowDown className="h-3 w-3" />
                                  ) : (
                                    <ArrowUpDown className="h-3 w-3 opacity-40" />
                                  )}
                                </span>
                              </button>
                            ) : (
                              <div
                                className={cn(
                                  "flex items-center",
                                  header.column.id === "actions" ? "justify-end" : "justify-start"
                                )}
                              >
                                {flexRender(header.column.columnDef.header, header.getContext())}
                              </div>
                            )}
                          </th>
                        )
                      )
                    )}
                  </tr>
                </thead>
                <tbody className="divide-line-subtle divide-y">
                  {rows.length ? (
                    renderedRows
                  ) : (
                    <tr>
                      <td colSpan={totalCols}>
                        <EmptyState icon={Search} title={emptyMessage} action={emptyStateAction} />
                      </td>
                    </tr>
                  )}
                </tbody>
                {rows.length > 0 && tableFooter && (
                  <tfoot className="border-border bg-band border-t">{tableFooter}</tfoot>
                )}
              </table>
            </div>
          </div>
        )}

        <div className="border-border bg-band flex items-center justify-between gap-2 border-t px-4 py-2">
          <p className="text-muted-foreground text-xs">
            {totalRows} result
            {totalRows !== 1 ? "s" : ""}
            {pageCount > 1 && ` · Page ${pageIndex + 1} of ${pageCount}`}
          </p>
          {pageCount > 1 && (
            <div className="flex items-center gap-1">
              <Button
                variant="outline"
                size="sm"
                className="h-11 w-11 p-0"
                onClick={() => goToPage(0)}
                disabled={!canPrevious}
                aria-label="First page"
              >
                <ChevronsLeft className="h-3.5 w-3.5" />
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-11 w-11 p-0"
                onClick={() => goToPage(pageIndex - 1)}
                disabled={!canPrevious}
                aria-label="Previous page"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-11 w-11 p-0"
                onClick={() => goToPage(pageIndex + 1)}
                disabled={!canNext}
                aria-label="Next page"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-11 w-11 p-0"
                onClick={() => goToPage(pageCount - 1)}
                disabled={!canNext}
                aria-label="Last page"
              >
                <ChevronsRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

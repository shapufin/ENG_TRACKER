import React from "react";
import type { RowSelectionState, OnChangeFn } from "@tanstack/react-table";
import { ChevronDown, ChevronRight } from "lucide-react";
import { GlassCard } from "@/components/ui/GlassCard";
import { DataTable } from "@/components/ui/DataTable";
import type { DataTableCardSpec } from "@/components/ui/DataTableCards";
import { StatusBadge, type StatusVariant } from "@/components/ui/StatusBadge";
import { TABLE_ROW_HOVER_CLASS } from "@/components/ui/tableStyles";
import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import { cn } from "@/lib/utils";
import { HoursLogWorkspaceToolbar, type FacetOption } from "./HoursLogWorkspaceToolbar";
import {
  countedHours,
  formatHoursValue,
  type HoursLogPayrollFilter,
  type HoursLogStatusFilter,
  type HoursLogViewMode,
} from "./useHoursLogWorkspace";

interface HoursLogWorkspaceToolbarConfig {
  viewMode: HoursLogViewMode;
  onViewModeChange: (mode: HoursLogViewMode) => void;
  groupedCount: number;
  allCount: number;
  filteredHours: number;
  filteredBlocks: number;
  filteredDays: number;
  search: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder: string;
  status: HoursLogStatusFilter;
  onStatusChange: (status: HoursLogStatusFilter) => void;
  statusCounts: { all: number; pending: number; approved: number; rejected: number };
  payroll: HoursLogPayrollFilter;
  onPayrollChange: (payroll: HoursLogPayrollFilter) => void;
  facetLabel?: string;
  facetOptions?: FacetOption[];
  facetKeys: string[];
  onFacetKeysChange: (keys: string[]) => void;
  onClearFacet: () => void;
  activeFacetChipLabel?: string;
  activeFilterCount: number;
  onResetFilters: () => void;
}

interface HoursLogDataTableProps<
  T extends { id: number; date: string; status?: string; hours?: number | string },
> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  columns: any[];
  data: T[];
  rowSelection: RowSelectionState;
  onRowSelectionChange: OnChangeFn<RowSelectionState>;
  storageKey: string;
  /** Phone card layout (below 768px); pages opt in by naming their column ids. */
  mobileCard?: DataTableCardSpec;
  /** Row/card tap (the pages open the record detail on phones only). */
  onRowClick?: (row: T) => void;
  /** Workspace toolbar configuration; if omitted, renders a simple Status chip fallback. */
  workspaceToolbar?: HoursLogWorkspaceToolbarConfig;
  /** Group key builder for Grouped by Day mode (defaults to `user:date`). */
  getGroupKey?: (row: T) => string;
  /** Optional actions rendered at the end of a multi-block group summary row. */
  renderGroupActions?: (rows: T[]) => React.ReactNode;
}

export const HoursLogDataTable = <
  T extends { id: number; date: string; user?: number; status?: string; hours?: number | string },
>({
  columns,
  data,
  rowSelection,
  onRowSelectionChange,
  storageKey,
  mobileCard,
  onRowClick,
  workspaceToolbar,
  getGroupKey,
  renderGroupActions,
}: HoursLogDataTableProps<T>) => {
  const isGrouped = workspaceToolbar?.viewMode === "grouped";

  const statusFilter = workspaceToolbar?.status ?? null;
  const sumHours = React.useCallback(
    (rows: T[]) =>
      Math.round(
        rows.reduce((sum, r) => sum + countedHours(Number(r.hours), r.status, statusFilter), 0) *
          100
      ) / 100,
    [statusFilter]
  );
  const totalHours = React.useMemo(() => sumHours(data), [sumHours, data]);

  const groupedConfig = React.useMemo(() => {
    if (!isGrouped) return undefined;
    return {
      getGroupKey: (row: T) =>
        getGroupKey ? getGroupKey(row) : `${String(row.user ?? "me")}:${row.date}`,
      getGroupLabel: (rows: { original: T }[]) =>
        `${formatDateDDMMYYYY(rows[0].original.date)} (${rows.length} blocks)`,
      isGroupDefaultExpanded: (rows: { original: T }[]) =>
        rows.some((r) => r.original.status === "pending"),
      renderGroupRow: ({
        key,
        rows: groupRows,
        isExpanded,
        toggle,
        colSpan,
        checkboxCell,
      }: {
        key: string;
        rows: { original: T }[];
        isExpanded: boolean;
        toggle: () => void;
        colSpan: number;
        checkboxCell: React.ReactNode;
      }) => {
        const items = groupRows.map((r) => r.original);
        const groupHours = sumHours(items);
        const statuses = new Set(items.map((r) => r.status).filter(Boolean));
        const onlyStatus = statuses.size === 1 ? Array.from(statuses)[0] : null;
        const dateLabel = formatDateDDMMYYYY(items[0].date);

        return (
          <tr
            key={key}
            data-group-expanded={isExpanded ? "true" : "false"}
            className={cn(isExpanded ? "bg-muted/50" : "bg-muted/35", TABLE_ROW_HOVER_CLASS)}
          >
            {checkboxCell}
            <td
              colSpan={colSpan}
              className={cn(
                "px-3 py-2.5",
                !checkboxCell && isExpanded && "border-l-primary/60 border-l-2"
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    aria-label={`${isExpanded ? "Collapse" : "Expand"} ${items.length} blocks on ${dateLabel}`}
                    onClick={toggle}
                    className="focus-visible:ring-focus text-foreground hover:bg-background/60 inline-flex min-h-9 items-center gap-2 rounded-md px-2 py-1 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:outline-hidden"
                  >
                    <span
                      className="border-border bg-background/80 text-muted-foreground inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border"
                      aria-hidden="true"
                    >
                      {isExpanded ? (
                        <ChevronDown className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5" />
                      )}
                    </span>
                    <span className="tabular-nums">{dateLabel}</span>
                    <span className="text-primary bg-primary/10 rounded-md px-1.5 py-0.5 text-xs font-medium tabular-nums">
                      {items.length} blocks
                    </span>
                  </button>

                  <span className="text-foreground font-mono text-xs font-semibold tabular-nums">
                    {formatHoursValue(groupHours)}h total
                  </span>

                  {onlyStatus ? (
                    <StatusBadge variant={onlyStatus as StatusVariant} appearance="plain" />
                  ) : (
                    <span className="text-muted-foreground text-xs font-medium">Mixed status</span>
                  )}
                </div>

                {renderGroupActions ? (
                  <div className="flex items-center gap-2">{renderGroupActions(items)}</div>
                ) : null}
              </div>
            </td>
          </tr>
        );
      },
    };
  }, [isGrouped, getGroupKey, renderGroupActions, sumHours]);

  const totalCols = columns.length + 1;

  return (
    <GlassCard delay={0} className="overflow-hidden p-0">
      <DataTable
        embedded
        columns={columns}
        data={data}
        enableRowSelection
        rowSelection={rowSelection}
        onRowSelectionChange={onRowSelectionChange}
        onPageChange={() => onRowSelectionChange({})}
        enableColumnVisibility
        storageKey={storageKey}
        getRowId={(row) => row.id.toString()}
        mobileCard={mobileCard}
        onRowClick={onRowClick}
        grouped={groupedConfig}
        renderToolbar={
          workspaceToolbar
            ? (columnsMenu) => (
                <HoursLogWorkspaceToolbar {...workspaceToolbar} columnsMenu={columnsMenu} />
              )
            : undefined
        }
        tableFooter={
          <tr>
            <td colSpan={totalCols} className="px-3 py-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground font-medium">
                  Filtered total ({data.length} {data.length === 1 ? "block" : "blocks"})
                </span>
                <span className="text-foreground font-mono font-semibold tabular-nums">
                  {formatHoursValue(totalHours)}h
                </span>
              </div>
            </td>
          </tr>
        }
      />
    </GlassCard>
  );
};

import React, { useCallback, useMemo, useState } from "react";
import { GlassCard } from "@/components/ui/GlassCard";
import { DataTable } from "@/components/ui/DataTable";
import {
  readStoredColumnOverride,
  writeStoredColumnOverride,
} from "@/components/ui/columnVisibilityStorage";
import { EmptyState } from "@/components/ui/EmptyState";
import { Button } from "@/components/ui/button";
import { Inbox, RotateCcw } from "lucide-react";
import { TeamMonthTable } from "./TeamMonthTable";
import { pendingIdsOf } from "@/lib/standbyDayGroups";
import type { GroupableRow, MonthlyTableSection } from "./TeamMonthTable";
import type { AppColumnDef } from "@/components/ui/tableTypes";
import type { DataTableCardSpec } from "@/components/ui/DataTableCards";
import type { OnChangeFn, RowSelectionState } from "@tanstack/react-table";

export type { MonthlyTableSection } from "./TeamMonthTable";

interface GroupSection<T extends GroupableRow> {
  key: string;
  title: string;
  rows: T[];
  summary?: string;
  pendingLabel?: string;
}

interface TeamGroupedTablesProps<T extends GroupableRow> {
  rows: T[];
  columnsBuilder: (currentRows: T[]) => AppColumnDef<T>[];
  emptyCopy: string;
  memberGroupMode: "range" | "none" | "team" | "italian_tl";
  userMetaMap: Map<number, { teamNames: string[]; italianTlName?: string | null }>;
  /** Phone card layout passed to every table, grouped or not. */
  mobileCard?: DataTableCardSpec;
  enableColumnVisibility?: boolean;
  storageKey?: string;
  defaultColumnVisibility?: Record<string, boolean>;
  enableRowSelection?: boolean;
  rowSelectionDisabled?: boolean;
  rowSelection?: RowSelectionState;
  onRowSelectionChange?: OnChangeFn<RowSelectionState>;
  buildSections?: (rows: T[]) => MonthlyTableSection<T>[];
  getRowClassName?: (row: T) => string;
  /** Called with the row ids (`getRowId` strings) of a month section when it collapses. */
  onSectionCollapse?: (rowIds: string[]) => void;
  /** Forwarded to the flat/grouped DataTables; the month table never shows it. Default true. */
  showColumnsMenu?: boolean;
  /** Forwarded to the flat/grouped DataTables; the month table never sorts. Default true. */
  enableSorting?: boolean;
  /**
   * Controlled column visibility (the page-level Columns menu on Team Overview).
   * When both are provided they replace the internal storage-backed state and are
   * forwarded to the month table and to every flat/grouped DataTable.
   */
  columnVisibility?: Record<string, boolean>;
  onColumnVisibilityChange?: (visibility: Record<string, boolean>) => void;
  /** Rendered under the table card(s); the page supplies the summary content. */
  footer?: React.ReactNode;
  /** Empty-state CTA that clears the page filters. */
  onResetFilters?: () => void;
  /** Team/manager grouping renders as in-table group rows; open all by default. */
  defaultOpenAll?: boolean;
  /** Inline sub-rows (same-day blocks) — forwarded to TeamMonthTable only. */
  canExpandRow?: (row: T) => boolean;
  renderExpandedRow?: (row: T) => React.ReactNode;
  expandedRowId?: string | null;
  onToggleExpand?: (rowId: string) => void;
}

// fallow-ignore-next-line complexity
export const TeamGroupedTables = <T extends GroupableRow>({
  rows,
  columnsBuilder,
  emptyCopy,
  memberGroupMode,
  userMetaMap,
  mobileCard,
  enableColumnVisibility = false,
  storageKey,
  defaultColumnVisibility,
  enableRowSelection = false,
  rowSelectionDisabled = false,
  rowSelection,
  onRowSelectionChange,
  buildSections,
  getRowClassName,
  onSectionCollapse,
  showColumnsMenu: showColumnsMenuProp = true,
  enableSorting = true,
  columnVisibility: controlledColumnVisibility,
  onColumnVisibilityChange: controlledOnColumnVisibilityChange,
  footer,
  onResetFilters,
  defaultOpenAll,
  canExpandRow,
  renderExpandedRow,
  expandedRowId,
  onToggleExpand,
}: TeamGroupedTablesProps<T>) => {
  const isColumnVisibilityControlled =
    controlledColumnVisibility !== undefined && controlledOnColumnVisibilityChange !== undefined;
  const [prevStorageKey, setPrevStorageKey] = useState(storageKey);
  // The user's explicit Columns-menu choices (v2): a `true` pins a column against auto-fit.
  const [internalColumnVisibility, setInternalColumnVisibility] = useState<Record<string, boolean>>(
    () => readStoredColumnOverride(storageKey, defaultColumnVisibility)
  );
  const columnVisibility = isColumnVisibilityControlled
    ? controlledColumnVisibility
    : internalColumnVisibility;

  if (!isColumnVisibilityControlled && prevStorageKey !== storageKey) {
    setPrevStorageKey(storageKey);
    setInternalColumnVisibility(readStoredColumnOverride(storageKey, defaultColumnVisibility));
  }

  const handleColumnVisibilityChange = useCallback(
    (next: Record<string, boolean>) => {
      if (isColumnVisibilityControlled) {
        controlledOnColumnVisibilityChange?.(next);
        return;
      }
      setInternalColumnVisibility(next);
      writeStoredColumnOverride(storageKey, next);
    },
    [isColumnVisibilityControlled, controlledOnColumnVisibilityChange, storageKey]
  );

  const monthlySections = useMemo(
    () => (memberGroupMode === "range" && buildSections ? buildSections(rows) : []),
    [memberGroupMode, buildSections, rows]
  );

  const monthColumns = useMemo(() => columnsBuilder(rows), [columnsBuilder, rows]);

  const visibilityProps = useMemo(
    () =>
      enableColumnVisibility
        ? {
            enableColumnVisibility: true,
            storageKey,
            columnVisibility,
            onColumnVisibilityChange: handleColumnVisibilityChange,
          }
        : {},
    [enableColumnVisibility, storageKey, columnVisibility, handleColumnVisibilityChange]
  );
  const selectionProps = useMemo(
    () =>
      enableRowSelection
        ? {
            enableRowSelection: true,
            rowSelectionDisabled,
            rowSelection,
            onRowSelectionChange,
          }
        : {},
    [enableRowSelection, rowSelectionDisabled, rowSelection, onRowSelectionChange]
  );

  const buildGroupSections = useCallback(
    (data: T[]): GroupSection<T>[] => {
      if (!data.length) return [];
      if (memberGroupMode === "none" || memberGroupMode === "range") {
        return [{ key: "all", title: "All entries", rows: data }];
      }
      const sections = new Map<string, GroupSection<T>>();
      const slugify = (value: string) =>
        value
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/(^-|-$)/g, "") || "na";
      // fallow-ignore-next-line complexity
      data.forEach((row) => {
        const meta = userMetaMap.get(row.user);
        if (memberGroupMode === "team") {
          const teamName = row.team_name || meta?.teamNames?.[0] || "No Team";
          const key = `team-${slugify(teamName)}`;
          if (!sections.has(key))
            sections.set(key, { key, title: teamName.toUpperCase(), rows: [] });
          sections.get(key)!.rows.push(row);
        } else {
          const tlName =
            meta?.italianTlName && meta.italianTlName.length > 0
              ? meta.italianTlName
              : "Unassigned Manager";
          const key = `itl-${slugify(tlName)}`;
          if (!sections.has(key))
            sections.set(key, { key, title: `MANAGER — ${tlName.toUpperCase()}`, rows: [] });
          sections.get(key)!.rows.push(row);
        }
      });
      return Array.from(sections.values()).sort((a, b) => a.title.localeCompare(b.title));
    },
    [memberGroupMode, userMetaMap]
  );

  const expandProps = useMemo(
    () =>
      canExpandRow && renderExpandedRow && onToggleExpand
        ? { canExpandRow, renderExpandedRow, expandedRowId, onToggleExpand }
        : {},
    [canExpandRow, renderExpandedRow, expandedRowId, onToggleExpand]
  );

  // Team / Manager grouping: computed once per rows/grouping change instead of
  // on every render (it walked every row and built a Map each time).
  const groupSections = useMemo<MonthlyTableSection<T>[]>(() => {
    if (memberGroupMode === "none" || memberGroupMode === "range") return [];
    return buildGroupSections(rows).map((section) => {
      const uniqueMembers = new Set(section.rows.map((row) => row.user)).size;
      const pendingCount = section.rows.reduce((sum, row) => sum + pendingIdsOf(row).length, 0);
      return {
        key: section.key,
        title: section.title,
        rows: section.rows,
        summary: `${uniqueMembers} ${uniqueMembers === 1 ? "member" : "members"} · ${section.rows.length} ${section.rows.length === 1 ? "entry" : "entries"}`,
        pendingLabel: pendingCount > 0 ? `${pendingCount} pending` : undefined,
      };
    });
  }, [buildGroupSections, memberGroupMode, rows]);

  const footerClass =
    "text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-xs tabular-nums";

  if (!rows.length) {
    return (
      <GlassCard>
        <EmptyState
          icon={Inbox}
          title={emptyCopy}
          action={
            onResetFilters ? (
              <Button type="button" variant="outline" size="control-sm" onClick={onResetFilters}>
                <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                Reset filters
              </Button>
            ) : undefined
          }
        />
      </GlassCard>
    );
  }

  if (memberGroupMode === "range" && buildSections) {
    return (
      <GlassCard className="overflow-hidden p-0">
        <TeamMonthTable
          sections={monthlySections}
          columns={monthColumns}
          mobileCard={mobileCard}
          getRowClassName={getRowClassName}
          onSectionCollapse={onSectionCollapse}
          columnVisibility={enableColumnVisibility ? columnVisibility : undefined}
          {...selectionProps}
          {...expandProps}
        />
        {footer && (
          <div className="border-border/60 bg-muted/30 border-t px-4 py-2">
            <div className={footerClass}>{footer}</div>
          </div>
        )}
      </GlassCard>
    );
  }

  if (memberGroupMode === "none" || memberGroupMode === "range") {
    return (
      <GlassCard className="overflow-hidden p-0">
        <DataTable
          embedded
          showColumnsMenu={showColumnsMenuProp}
          enableSorting={enableSorting}
          data={rows}
          columns={monthColumns}
          getRowId={(row) => row.id.toString()}
          mobileCard={mobileCard}
          getRowClassName={getRowClassName}
          {...visibilityProps}
          {...selectionProps}
        />
        {footer && (
          <div className="border-border/60 bg-muted/30 border-t px-4 py-2">
            <div className={footerClass}>{footer}</div>
          </div>
        )}
      </GlassCard>
    );
  }

  return (
    <GlassCard className="overflow-hidden p-0">
      <TeamMonthTable
        sections={groupSections}
        columns={monthColumns}
        mobileCard={mobileCard}
        getRowClassName={getRowClassName}
        onSectionCollapse={onSectionCollapse}
        columnVisibility={enableColumnVisibility ? columnVisibility : undefined}
        defaultOpenAll={defaultOpenAll ?? true}
        {...selectionProps}
        {...expandProps}
      />
      {footer && (
        <div className="border-border/60 bg-muted/30 border-t px-4 py-2">
          <div className={footerClass}>{footer}</div>
        </div>
      )}
    </GlassCard>
  );
};

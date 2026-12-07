import React, { useEffect, useMemo, useRef } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FilterToolbar } from "@/components/ui/FilterToolbar";
import { SearchField } from "@/components/ui/SearchField";
import { Button } from "@/components/ui/button";
import { GlassCard } from "@/components/ui/GlassCard";
import { Badge } from "@/components/ui/badge";
import { RotateCcw, ChevronLeft, ChevronRight, Inbox } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatBusinessDuration } from "./previewTable";
import { TABLE_HEAD_CELL_CLASS, TABLE_HEAD_ROW_CLASS } from "@/components/ui/tableStyles";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { MOBILE_CARD_QUERY } from "@/components/ui/DataTableCards";
import { useTicketKPITickets } from "../pages/hooks/useTicketKPITickets";
import type { TicketQueryFilters, TicketRecord } from "../types/ticketKPI";

export interface TicketRecordsFilterRequest {
  field: "status" | "priority" | "category";
  value: string;
  month: string;
  userId: number;
}

interface MemberTicketRecordsTableProps {
  showHeading?: boolean;
  requestedFilter?: TicketRecordsFilterRequest;
  onFilterRequestConsumed?: () => void;
  /** Single month (YYYY-MM-DD). Mutually exclusive with `year`. */
  month?: string;
  /** Full year (YYYY). Mutually exclusive with `month`. */
  year?: number;
  userId?: number;
  /** When false the query is disabled (e.g. no data context). */
  enabled?: boolean;
}

// Standard fields rendered with friendly formatting. Everything else falls
// back to the raw uploaded value from `raw_data`.
const STANDARD_FIELDS = [
  "ticket_id",
  "title",
  "status",
  "priority",
  "category",
  "assignee",
  "requester",
  "created_at",
  "resolved_at",
  "time_to_resolution_hours",
  "sla_breached",
  "is_standby",
] as const;

const FIELD_LABELS: Record<string, string> = {
  ticket_id: "Ticket ID",
  title: "Title",
  status: "Status",
  priority: "Priority",
  category: "Category",
  assignee: "Assignee",
  requester: "Requester",
  created_at: "Created",
  resolved_at: "Resolved",
  time_to_resolution_hours: "Resolution (h)",
  sla_breached: "SLA",
  is_standby: "Standby",
};

/** Fields with dedicated filter dropdowns (not rendered as dynamic filters). */
const STANDARD_FILTER_KEYS = new Set(["status", "priority", "category", "assignee", "requester"]);

const labelFor = (field: string): string =>
  FIELD_LABELS[field] ?? field.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

const formatDateTime = (value: string | null): string => {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString();
};

const STATUS_BADGE_CLASS: Record<string, string> = {
  closed: "bg-tone-success-surface text-tone-success-text border-tone-success-border",
  open: "bg-tone-info-surface text-tone-info-text border-tone-info-border",
  approved: "bg-tone-success-surface text-tone-success-text border-tone-success-border",
  rejected: "bg-tone-danger-surface text-tone-danger-text border-tone-danger-border",
  cancelled: "bg-tone-neutral-surface text-tone-neutral-text border-tone-neutral-border",
};

const renderStatusCell = (row: TicketRecord): React.ReactNode => {
  // The server's group first: "Closed Satisfaction Verified" is closed, whatever its wording.
  const cls =
    STATUS_BADGE_CLASS[row.status_group ?? ""] ??
    STATUS_BADGE_CLASS[row.status?.toLowerCase()] ??
    "bg-muted text-muted-foreground border-border";
  return row.status ? (
    <Badge variant="outline" className={cn("font-medium", cls)}>
      {row.status}
    </Badge>
  ) : (
    "—"
  );
};

const renderSlaCell = (row: TicketRecord): React.ReactNode => {
  if (row.sla_breached === null || row.sla_breached === undefined) return "—";
  return row.sla_breached ? (
    <Badge
      variant="outline"
      className="border-tone-danger-border bg-tone-danger-surface text-tone-danger-text"
    >
      Breached
    </Badge>
  ) : (
    <Badge
      variant="outline"
      className="border-tone-success-border bg-tone-success-surface text-tone-success-text"
    >
      OK
    </Badge>
  );
};

const renderStandbyCell = (row: TicketRecord): React.ReactNode => {
  if (row.is_standby === null || row.is_standby === undefined) return "—";
  return row.is_standby ? (
    <Badge
      variant="outline"
      className="border-tone-warning-border bg-tone-warning-surface text-tone-warning-text"
    >
      Standby
    </Badge>
  ) : (
    "No"
  );
};

const renderDefaultCell = (field: string, row: TicketRecord): React.ReactNode => {
  if (STANDARD_FIELDS.includes(field as (typeof STANDARD_FIELDS)[number])) {
    const value = row[field as keyof TicketRecord];
    return value === "" || value == null ? "—" : String(value);
  }
  const raw = row.raw_data?.[field];
  if (row.business_duration_column && field === row.business_duration_column) {
    return formatBusinessDuration(raw);
  }
  if (raw === null || raw === undefined || raw === "") return "—";
  return typeof raw === "object" ? JSON.stringify(raw) : String(raw);
};

const renderCell = (field: string, row: TicketRecord): React.ReactNode => {
  switch (field) {
    case "status":
      return renderStatusCell(row);
    case "sla_breached":
      return renderSlaCell(row);
    case "is_standby":
      return renderStandbyCell(row);
    case "created_at":
    case "resolved_at":
      return formatDateTime(row[field]);
    case "time_to_resolution_hours":
      return row.time_to_resolution_hours != null
        ? `${row.time_to_resolution_hours.toFixed(1)}h`
        : "—";
    case "title":
      return (
        <span className="block max-w-[280px] truncate" title={row.title}>
          {row.title || "—"}
        </span>
      );
    default:
      return renderDefaultCell(field, row);
  }
};

const ALL = "__all__";

const FilterSelect: React.FC<{
  label: string;
  value: string;
  options: string[];
  onChange: (v: string) => void;
}> = ({ label, value, options, onChange }) => (
  <Select value={value || ALL} onValueChange={(v) => onChange(v === ALL ? "" : v)}>
    <SelectTrigger aria-label={`Filter by ${label}`} className="w-[150px]">
      <SelectValue placeholder={label} />
    </SelectTrigger>
    <SelectContent>
      <SelectItem value={ALL}>All {label}</SelectItem>
      {value && !options.includes(value) && <SelectItem value={value}>{value}</SelectItem>}
      {options.map((opt) => (
        <SelectItem key={opt} value={opt}>
          {opt}
        </SelectItem>
      ))}
    </SelectContent>
  </Select>
);

type FilterBarProps = {
  filters: TicketQueryFilters;
  filterOptions: Record<string, string[]>;
  dynamicFilterKeys: string[];
  hasActiveFilters: boolean;
  updateFilter: <K extends keyof TicketQueryFilters>(key: K, value: TicketQueryFilters[K]) => void;
  updateDynamicField: (field: string, value: string) => void;
  resetFilters: () => void;
};

const TicketRecordsFilterBar: React.FC<FilterBarProps> = ({
  filters,
  filterOptions,
  dynamicFilterKeys,
  hasActiveFilters,
  updateFilter,
  updateDynamicField,
  resetFilters,
}) => (
  <FilterToolbar>
    <FilterToolbar.Search className="max-w-xs">
      <SearchField
        placeholder="Search tickets…"
        aria-label="Search tickets"
        value={filters.search ?? ""}
        onChange={(v) => updateFilter("search", v)}
      />
    </FilterToolbar.Search>
    {(["status", "priority", "category", "assignee", "requester"] as const).map((field) => (
      <FilterSelect
        key={field}
        label={field}
        value={filters[field] ?? ""}
        options={filterOptions[field] ?? []}
        onChange={(v) => updateFilter(field, v)}
      />
    ))}
    <Select
      value={filters.sla_breached === undefined ? ALL : String(filters.sla_breached)}
      onValueChange={(v) => updateFilter("sla_breached", v === ALL ? undefined : v === "true")}
    >
      <SelectTrigger className="w-[150px]">
        <SelectValue placeholder="SLA" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>All SLA</SelectItem>
        <SelectItem value="true">SLA breached</SelectItem>
        <SelectItem value="false">Within SLA</SelectItem>
      </SelectContent>
    </Select>
    <Select
      value={filters.is_standby === undefined ? ALL : String(filters.is_standby)}
      onValueChange={(v) => updateFilter("is_standby", v === ALL ? undefined : v === "true")}
    >
      <SelectTrigger aria-label="Filter by standby" className="w-[150px]">
        <SelectValue placeholder="Standby" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>All Standby</SelectItem>
        <SelectItem value="true">Standby</SelectItem>
        <SelectItem value="false">Non-standby</SelectItem>
      </SelectContent>
    </Select>
    {/* Dynamic field filters (e.g. operatore, caller, etc.) */}
    {dynamicFilterKeys.map((field) => (
      <FilterSelect
        key={field}
        label={field.replace(/_/g, " ")}
        value={filters.dynamicFields?.[field] ?? ""}
        options={filterOptions[field] ?? []}
        onChange={(v) => updateDynamicField(field, v)}
      />
    ))}
    {hasActiveFilters && (
      <Button variant="ghost" size="control" onClick={resetFilters}>
        <RotateCcw className="mr-1 h-3.5 w-3.5" /> Reset
      </Button>
    )}
  </FilterToolbar>
);

type TableBodyProps = {
  columns: string[];
  results: TicketRecord[];
  isLoading: boolean;
  isError: boolean;
  hasActiveFilters: boolean;
};

const TicketRecordsTableBody: React.FC<TableBodyProps> = ({
  columns,
  results,
  isLoading,
  isError,
  hasActiveFilters,
}) => (
  <tbody className="divide-border/30 divide-y">
    {isLoading ? (
      <tr>
        <td colSpan={columns.length} className="text-muted-foreground px-4 py-10 text-center">
          Loading tickets…
        </td>
      </tr>
    ) : isError ? (
      <tr>
        <td colSpan={columns.length} className="text-muted-foreground px-4 py-10 text-center">
          Failed to load ticket records. Try adjusting filters or reloading.
        </td>
      </tr>
    ) : results.length === 0 ? (
      <tr>
        <td colSpan={columns.length} className="px-4 py-12 text-center">
          <div className="text-muted-foreground flex flex-col items-center gap-2">
            <Inbox className="h-8 w-8 opacity-30" />
            <p className="text-sm">
              {hasActiveFilters
                ? "No tickets match the current filters."
                : "No ticket records for this month."}
            </p>
          </div>
        </td>
      </tr>
    ) : (
      results.map((row) => (
        <tr key={row.id} className="hover:bg-muted/25 transition-colors">
          {columns.map((field) => (
            <td key={field} className="px-4 py-3 align-middle">
              {renderCell(field, row)}
            </td>
          ))}
        </tr>
      ))
    )}
  </tbody>
);

type CardsProps = TableBodyProps;

const CARD_HEADLINE = new Set(["ticket_id", "title", "status", "sla_breached"]);

/** Phone layout: one card per ticket, same cell renderers as the table. */
const TicketRecordCards: React.FC<CardsProps> = ({
  columns,
  results,
  isLoading,
  isError,
  hasActiveFilters,
}) => {
  if (isLoading || isError || results.length === 0) {
    const message = isLoading
      ? "Loading tickets…"
      : isError
        ? "Failed to load ticket records. Try adjusting filters or reloading."
        : hasActiveFilters
          ? "No tickets match the current filters."
          : "No ticket records for this month.";
    return <p className="text-muted-foreground px-4 py-10 text-center text-sm">{message}</p>;
  }
  const details = columns.filter((f) => !CARD_HEADLINE.has(f));
  return (
    <ul className="divide-border/30 divide-y">
      {results.map((row) => (
        <li key={row.id} className="space-y-2 px-4 py-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-muted-foreground text-xs tabular-nums">
                {renderCell("ticket_id", row)}
              </p>
              <p className="text-sm font-medium break-words">{row.title || "—"}</p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              {renderCell("status", row)}
              {row.sla_breached != null && renderCell("sla_breached", row)}
            </div>
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
            {details.map((field) => (
              <React.Fragment key={field}>
                <dt className="text-muted-foreground">{labelFor(field)}</dt>
                <dd className="min-w-0 break-words">{renderCell(field, row)}</dd>
              </React.Fragment>
            ))}
          </dl>
        </li>
      ))}
    </ul>
  );
};

type PaginationProps = {
  page: number;
  pageSize: number;
  pageSizeOptions: number[];
  totalCount: number;
  totalPages: number;
  rangeStart: number;
  rangeEnd: number;
  isFetching: boolean;
  isLoading: boolean;
  setPage: (page: number) => void;
  setPageSize: (size: number) => void;
};

const TicketRecordsPagination: React.FC<PaginationProps> = ({
  page,
  pageSize,
  pageSizeOptions,
  totalCount,
  totalPages,
  rangeStart,
  rangeEnd,
  isFetching,
  isLoading,
  setPage,
  setPageSize,
}) => (
  <div className="flex flex-wrap items-center justify-between gap-3 px-1">
    <p className="text-muted-foreground text-xs">
      {totalCount === 0 ? "0 results" : `Showing ${rangeStart}–${rangeEnd} of ${totalCount}`}
      {isFetching && !isLoading && " · updating…"}
    </p>
    <div className="flex items-center gap-2">
      <Select value={String(pageSize)} onValueChange={(v) => setPageSize(Number(v))}>
        <SelectTrigger controlSize="sm" className="w-[110px]">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {pageSizeOptions.map((size) => (
            <SelectItem key={size} value={String(size)}>
              {size} / page
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button
        variant="outline"
        size="control-sm"
        aria-label="Previous page"
        disabled={page <= 1}
        onClick={() => setPage(page - 1)}
      >
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
      </Button>
      <span className="text-muted-foreground text-xs tabular-nums">
        Page {page} of {totalPages}
      </span>
      <Button
        variant="outline"
        size="control-sm"
        aria-label="Next page"
        disabled={page >= totalPages}
        onClick={() => setPage(page + 1)}
      >
        <ChevronRight className="h-4 w-4" aria-hidden="true" />
      </Button>
    </div>
  </div>
);

export const MemberTicketRecordsTable: React.FC<MemberTicketRecordsTableProps> = ({
  month,
  year,
  userId,
  enabled = true,
  showHeading = true,
  requestedFilter,
  onFilterRequestConsumed,
}) => {
  const {
    data,
    isLoading,
    isFetching,
    isError,
    page,
    setPage,
    pageSize,
    setPageSize,
    pageSizeOptions,
    filters,
    updateFilter,
    updateDynamicField,
    resetFilters,
    availableFields,
    filterOptions,
    totalCount,
    totalPages,
  } = useTicketKPITickets({ month, year, userId, enabled });

  const lastConsumed = useRef<TicketRecordsFilterRequest>(undefined);
  useEffect(() => {
    if (!requestedFilter || lastConsumed.current === requestedFilter) return;
    lastConsumed.current = requestedFilter;
    if (
      enabled &&
      year === undefined &&
      requestedFilter.month === month &&
      requestedFilter.userId === userId
    ) {
      updateFilter(requestedFilter.field, requestedFilter.value);
    }
    onFilterRequestConsumed?.();
  }, [enabled, month, year, userId, requestedFilter, updateFilter, onFilterRequestConsumed]);

  // Order columns: standard fields first (in canonical order), then extras.
  const columns = useMemo(() => {
    const extras = availableFields.filter(
      (f) => !STANDARD_FIELDS.includes(f as (typeof STANDARD_FIELDS)[number])
    );
    return [...STANDARD_FIELDS, ...extras];
  }, [availableFields]);

  // Dynamic field filters: keys in filterOptions that aren't standard filter fields
  const dynamicFilterKeys = useMemo(
    () =>
      Object.keys(filterOptions).filter(
        (k) => !STANDARD_FILTER_KEYS.has(k) && filterOptions[k] && filterOptions[k].length > 0
      ),
    [filterOptions]
  );

  const isPhone = useMediaQuery(MOBILE_CARD_QUERY);
  const results = data?.results ?? [];
  const hasActiveFilters = !!(
    filters.status ||
    filters.priority ||
    filters.category ||
    filters.assignee ||
    filters.requester ||
    filters.search ||
    filters.sla_breached !== undefined ||
    filters.is_standby !== undefined ||
    (filters.dynamicFields && Object.values(filters.dynamicFields).some((v) => v))
  );

  const rangeStart = totalCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = Math.min(page * pageSize, totalCount);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-1">
        {showHeading && <h3 className="text-lg font-semibold">Ticket Records</h3>}
        <p className="text-muted-foreground text-xs">
          Every uploaded ticket for the selected period. Columns are discovered automatically from
          the uploaded file. Filter, search, and paginate server-side.
        </p>
      </div>

      {/* Filter bar */}
      <TicketRecordsFilterBar
        filters={filters}
        filterOptions={filterOptions}
        dynamicFilterKeys={dynamicFilterKeys}
        hasActiveFilters={hasActiveFilters}
        updateFilter={updateFilter}
        updateDynamicField={updateDynamicField}
        resetFilters={resetFilters}
      />

      {/* Table */}
      <GlassCard className="p-0">
        {isPhone ? (
          <TicketRecordCards
            columns={columns}
            results={results}
            isLoading={isLoading}
            isError={isError}
            hasActiveFilters={hasActiveFilters}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-max text-sm">
              <thead>
                <tr className={TABLE_HEAD_ROW_CLASS}>
                  {columns.map((field) => (
                    <th key={field} className={TABLE_HEAD_CELL_CLASS}>
                      {labelFor(field)}
                    </th>
                  ))}
                </tr>
              </thead>
              <TicketRecordsTableBody
                columns={columns}
                results={results}
                isLoading={isLoading}
                isError={isError}
                hasActiveFilters={hasActiveFilters}
              />
            </table>
          </div>
        )}
      </GlassCard>

      {/* Server-side pagination */}
      <TicketRecordsPagination
        page={page}
        pageSize={pageSize}
        pageSizeOptions={pageSizeOptions}
        totalCount={totalCount}
        totalPages={totalPages}
        rangeStart={rangeStart}
        rangeEnd={rangeEnd}
        isFetching={isFetching}
        isLoading={isLoading}
        setPage={setPage}
        setPageSize={setPageSize}
      />
    </div>
  );
};

import React, { useEffect, useMemo, useRef, useState } from "react";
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
import { ChevronLeft, ChevronRight, Copy, Download, Eye, SlidersHorizontal } from "lucide-react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAuth } from "@/context/AuthContext";
import { usePermissions } from "@/context/PermissionContext";
import { downloadBlobResponse, exportErrorMessage } from "@/lib/download";
import { cn } from "@/lib/utils";
import { DataTable } from "@/components/ui/DataTable";
import type { AppColumnDef } from "@/components/ui/tableTypes";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { toneSurfaceClass, type Tone } from "@/components/ui/tone";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Chip } from "@/components/ui/Chip";
import { TicketRecordDetail } from "./TicketRecordDetail";
import { formatBusinessDuration } from "../utils/formatBusinessDuration";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { MOBILE_CARD_QUERY } from "@/components/ui/DataTableCards";
import { useTicketKPITickets } from "../pages/hooks/useTicketKPITickets";
import { useMemberIdentity } from "../pages/hooks/useMemberIdentity";
import { ticketKPIService } from "../services/ticketKPIService";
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
  "opened_at",
  "created_at",
  "resolved_at",
  "time_to_resolution_hours",
  "business_duration_seconds",
  "sla_breached",
  "standby_tagged",
] as const;

const FIELD_LABELS: Record<string, string> = {
  ticket_id: "Ticket ID",
  title: "Title",
  status: "Status",
  priority: "Priority",
  category: "Category",
  assignee: "Assignee",
  requester: "Requester",
  opened_at: "Opened",
  created_at: "Created",
  resolved_at: "Resolved",
  time_to_resolution_hours: "Resolution (h)",
  sla_breached: "SLA",
  standby_tagged: "Tags",
  business_duration_seconds: "Business duration",
};

/** Fields with dedicated filter dropdowns (not rendered as dynamic filters). */
const STANDARD_FILTERS = ["status", "priority", "category", "assignee", "requester"] as const;
const STANDARD_FILTER_KEYS = new Set<string>(STANDARD_FILTERS);

const labelFor = (field: string): string =>
  FIELD_LABELS[field] ?? field.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

const ticketDateTime = new Intl.DateTimeFormat(undefined, {
  dateStyle: "short",
  timeStyle: "short",
});

const formatDateTime = (value: string | null): string => {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : ticketDateTime.format(d);
};

const STATUS_TONES: Record<string, Tone> = {
  closed: "success",
  open: "info",
  approved: "success",
  rejected: "danger",
  cancelled: "neutral",
};

const renderStatusCell = (row: TicketRecord): React.ReactNode =>
  row.status ? (
    <Badge
      variant="outline"
      className={cn(
        "max-w-full truncate font-medium",
        toneSurfaceClass[
          STATUS_TONES[row.status_group ?? ""] ??
            STATUS_TONES[row.status.toLowerCase()] ??
            "neutral"
        ]
      )}
      title={row.status}
    >
      {row.status}
    </Badge>
  ) : (
    "—"
  );

const renderSlaCell = (row: TicketRecord): React.ReactNode =>
  row.sla_breached == null ? (
    "—"
  ) : (
    <StatusBadge
      variant={row.sla_breached ? "rejected" : "approved"}
      label={row.sla_breached ? "Breached" : "Within SLA"}
      isShowIcon={false}
      isCompact
    />
  );

const renderTags = (row: TicketRecord) => (
  <div className="flex flex-wrap gap-1">
    {row.standby_tagged && (
      <Badge variant="outline" className={toneSurfaceClass.warning}>
        Standby
      </Badge>
    )}
    {row.standby_reasons?.includes("holiday") && (
      <Badge variant="outline" className={toneSurfaceClass.info}>
        Holiday
      </Badge>
    )}
  </div>
);

const mono = (value: React.ReactNode) => <span className="font-mono tabular-nums">{value}</span>;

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

const copyTicketId = async (ticketId: string) => {
  try {
    await navigator.clipboard.writeText(ticketId);
    toast.success(`Copied ${ticketId}`);
  } catch {
    toast.error("Could not copy the ticket ID");
  }
};

const renderTicketId = (row: TicketRecord) => (
  <span className="inline-flex max-w-full items-center gap-1">
    <span className="truncate">{mono(renderDefaultCell("ticket_id", row))}</span>
    {row.ticket_id && (
      <Button
        variant="ghost"
        size="control-sm"
        className="shrink-0"
        aria-label={"Copy ticket ID " + row.ticket_id}
        title="Copy ticket ID"
        onClick={() => copyTicketId(row.ticket_id)}
      >
        <Copy className="size-3" aria-hidden="true" />
      </Button>
    )}
  </span>
);

/** Columns the tickets endpoint can order by. */
const SORTABLE_FIELDS = new Set([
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
]);

const renderCell = (field: string, row: TicketRecord): React.ReactNode => {
  switch (field) {
    case "status":
      return renderStatusCell(row);
    case "sla_breached":
      return renderSlaCell(row);
    case "opened_at":
    case "created_at":
    case "resolved_at":
      return mono(formatDateTime(row[field]));
    case "ticket_id":
      return renderTicketId(row);
    case "business_duration_seconds":
      return mono(formatBusinessDuration(row.business_duration_seconds));
    case "standby_tagged":
      return row.standby_tagged ? renderTags(row) : "—";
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
    <SelectTrigger aria-label={label} className="w-full min-w-0">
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
  pageSizeControl?: React.ReactNode;
  filters: TicketQueryFilters;
  filterOptions: Record<string, string[]>;
  dynamicFilterKeys: string[];
  updateFilter: <K extends keyof TicketQueryFilters>(key: K, value: TicketQueryFilters[K]) => void;
  updateDynamicField: (field: string, value: string) => void;
  resetFilters: () => void;
};

const TicketRecordsFilterBar: React.FC<FilterBarProps> = ({
  pageSizeControl,
  filters,
  filterOptions,
  dynamicFilterKeys,
  updateFilter,
  updateDynamicField,
  resetFilters,
}) => {
  const selectFilters = [
    ...STANDARD_FILTERS.map((field) => ({
      field,
      value: filters[field] ?? "",
      onChange: (value: string) => updateFilter(field, value),
    })),
    ...dynamicFilterKeys.map((field) => ({
      field,
      value: filters.dynamicFields?.[field] ?? "",
      onChange: (value: string) => updateDynamicField(field, value),
    })),
  ];
  const slaValue =
    filters.sla_breached === undefined ? "" : filters.sla_breached ? "Breached" : "Within SLA";
  const activeFilters = [
    { field: "search", value: filters.search ?? "", onChange: () => updateFilter("search", "") },
    ...selectFilters,
    {
      field: "sla_breached",
      value: slaValue,
      onChange: () => updateFilter("sla_breached", undefined),
    },
  ].filter(({ value }) => value);

  return (
    <div className="space-y-2">
      <FilterToolbar>
        <FilterToolbar.Search className="max-w-xs min-w-0">
          <SearchField
            placeholder="Search tickets…"
            aria-label="Search tickets"
            value={filters.search ?? ""}
            onChange={(value) => updateFilter("search", value)}
          />
        </FilterToolbar.Search>
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" size="control" className="gap-2">
              <SlidersHorizontal className="size-4" aria-hidden="true" />
              Filters
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            className="grid max-h-[min(60vh,var(--radix-popover-content-available-height))] w-80 max-w-[calc(100vw-2rem)] gap-3 overflow-y-auto"
          >
            {selectFilters.map(({ field, value, onChange }) => (
              <div key={field} className="grid min-w-0 gap-1">
                <span className="text-sm font-medium">{labelFor(field)}</span>
                <FilterSelect
                  label={labelFor(field)}
                  value={value}
                  options={filterOptions[field] ?? []}
                  onChange={onChange}
                />
              </div>
            ))}
            <div className="grid gap-1">
              <span className="text-sm font-medium">SLA</span>
              <Select
                value={filters.sla_breached === undefined ? ALL : String(filters.sla_breached)}
                onValueChange={(value) =>
                  updateFilter("sla_breached", value === ALL ? undefined : value === "true")
                }
              >
                <SelectTrigger aria-label="SLA" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All SLA</SelectItem>
                  <SelectItem value="true">Breached</SelectItem>
                  <SelectItem value="false">Within SLA</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </PopoverContent>
        </Popover>
        {pageSizeControl && <FilterToolbar.Group>{pageSizeControl}</FilterToolbar.Group>}
      </FilterToolbar>
      {activeFilters.length > 0 && (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Active filters">
          {activeFilters.map(({ field, value, onChange }) => (
            <Chip
              key={field}
              pressed
              className="max-w-full"
              onClick={() => onChange("")}
              aria-label={"Remove " + labelFor(field) + " filter: " + value}
            >
              <span className="truncate">
                {labelFor(field)}: {value}
              </span>
              <span aria-hidden="true">×</span>
            </Chip>
          ))}
          <Button variant="ghost" size="control-sm" onClick={resetFilters}>
            Reset all filters
          </Button>
        </div>
      )}
    </div>
  );
};

interface CardsProps {
  columns: string[];
  results: TicketRecord[];
  message: string;
  onOpen: (row: TicketRecord, trigger: HTMLButtonElement) => void;
}

const TicketOpenAction = ({ row, onOpen }: { row: TicketRecord; onOpen: CardsProps["onOpen"] }) => (
  <Button
    variant="ghost"
    size="control-sm"
    aria-label={"Open ticket " + (row.ticket_id || row.id)}
    onClick={(event) => onOpen(row, event.currentTarget)}
  >
    <Eye className="size-4" aria-hidden="true" />
  </Button>
);

const CARD_HEADLINE = new Set(["ticket_id", "title", "status", "sla_breached", "standby_tagged"]);

/** Phone layout: one card per ticket, same cell renderers as the table. */
const TicketRecordCards: React.FC<CardsProps> = ({ columns, results, message, onOpen }) => {
  if (message) {
    return <p className="text-muted-foreground px-4 py-10 text-center text-sm">{message}</p>;
  }
  const details = columns.filter((f) => !CARD_HEADLINE.has(f));
  return (
    <ul className="divide-line-subtle divide-y">
      {results.map((row) => (
        <li key={row.id} className="space-y-2 px-4 py-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-muted-foreground font-mono text-xs tabular-nums">
                {renderCell("ticket_id", row)}
              </p>
              <p className="text-sm font-medium break-words">{row.title || "—"}</p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              {renderCell("status", row)}
              {row.sla_breached != null && renderSlaCell(row)}
              {renderTags(row)}
              <TicketOpenAction row={row} onOpen={onOpen} />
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
  pageSizeControl: React.ReactNode;
  totalCount: number;
  totalPages: number;
  rangeStart: number;
  rangeEnd: number;
  isFetching: boolean;
  isLoading: boolean;
  setPage: (page: number) => void;
};

const TicketRecordsPagination: React.FC<PaginationProps> = ({
  page,
  pageSizeControl,
  totalCount,
  totalPages,
  rangeStart,
  rangeEnd,
  isFetching,
  isLoading,
  setPage,
}) => (
  <div className="border-border flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3">
    <p className="text-muted-foreground font-mono text-xs tabular-nums">
      {totalCount === 0 ? "0 results" : `Showing ${rangeStart}–${rangeEnd} of ${totalCount}`}
      {isFetching && !isLoading && " · updating…"}
    </p>
    <div className="flex items-center gap-2">
      {pageSizeControl}
      <Button
        variant="outline"
        size="control-sm"
        aria-label="Previous page"
        disabled={page <= 1}
        onClick={() => setPage(page - 1)}
      >
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
      </Button>
      <span className="text-muted-foreground font-mono text-xs tabular-nums">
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

const COLUMN_LAYOUT: Record<string, { size: number; priority: 1 | 2 | 3 }> = {
  ticket_id: { size: 152, priority: 1 },
  title: { size: 240, priority: 1 },
  status: { size: 116, priority: 2 },
  priority: { size: 96, priority: 3 },
  opened_at: { size: 170, priority: 2 },
  sla_breached: { size: 108, priority: 1 },
  standby_tagged: { size: 154, priority: 2 },
  business_duration_seconds: { size: 148, priority: 2 },
};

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
    ordering,
    toggleSort,
    setOrdering,
    availableFields,
    filterOptions,
    totalCount,
    totalPages,
  } = useTicketKPITickets({ month, year, userId, enabled });

  // Same rule as TicketKPIDashboardPage: the server refuses a Project Manager
  // an export of someone else's rows, unless they also lead or administer them.
  const { user } = useAuth();
  const { isTeamLeader, isHR, isProjectManager } = usePermissions();
  const { squadMembers } = useMemberIdentity(userId);
  const canExport = !(
    userId !== user?.id &&
    isProjectManager &&
    !(
      user?.is_staff ||
      user?.is_superuser ||
      isHR ||
      (isTeamLeader && squadMembers?.some((member) => member.id === userId))
    )
  );
  const exportRows = useMutation({
    mutationFn: () =>
      ticketKPIService.exportTickets({ month, year, user_id: userId, filters, ordering }),
    onSuccess: (blob) => downloadBlobResponse(blob, `tickets-${month?.slice(0, 7) ?? year}.csv`),
    onError: (error) => toast.error(exportErrorMessage(error, "Could not export tickets")),
  });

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
      [
        ...new Set([...Object.keys(filterOptions), ...Object.keys(filters.dynamicFields ?? {})]),
      ].filter(
        (key) =>
          !STANDARD_FILTER_KEYS.has(key) &&
          (filterOptions[key]?.length || filters.dynamicFields?.[key])
      ),
    [filterOptions, filters.dynamicFields]
  );

  const isPhone = useMediaQuery(MOBILE_CARD_QUERY);
  const results = data?.results ?? [];
  const scope = JSON.stringify([month, year, userId]);
  const [detail, setDetail] = useState<{
    row: TicketRecord;
    trigger: HTMLButtonElement;
    scope: string;
  }>();
  if (detail && detail.scope !== scope) setDetail(undefined);
  const openTicket = React.useCallback<CardsProps["onOpen"]>(
    (row, trigger) => {
      setDetail({ row, trigger, scope });
    },
    [scope]
  );
  const desktopColumns = useMemo<AppColumnDef<TicketRecord>[]>(
    () => [
      ...columns.map((field): AppColumnDef<TicketRecord> => {
        const layout = COLUMN_LAYOUT[field] ?? { size: 144, priority: 3 };
        return {
          id: field,
          accessorFn: (row) => row[field as keyof TicketRecord],
          header: labelFor(field),
          enableSorting: SORTABLE_FIELDS.has(field),
          size: layout.size,
          meta: { priority: layout.priority, truncate: true },
          cell: ({ row }) => renderCell(field, row.original),
        };
      }),
      {
        id: "actions",
        enableSorting: false,
        header: () => <span className="sr-only">Actions</span>,
        size: 48,
        cell: ({ row }) => <TicketOpenAction row={row.original} onOpen={openTicket} />,
      },
    ],
    [columns, openTicket]
  );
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

  const emptyMessage = hasActiveFilters
    ? "No tickets match the current filters."
    : year
      ? "No ticket records for this year."
      : "No ticket records for this month.";
  const message = isLoading
    ? "Loading tickets…"
    : isError
      ? "Failed to load ticket records. Try adjusting filters or reloading."
      : results.length === 0
        ? emptyMessage
        : "";

  const pageSizeControl = (
    <Select value={String(pageSize)} onValueChange={(value) => setPageSize(Number(value))}>
      <SelectTrigger
        aria-label="Tickets per page"
        controlSize={isPhone ? "sm" : undefined}
        className="w-28 font-mono tabular-nums"
      >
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
  );
  const filterBar = (
    <TicketRecordsFilterBar
      pageSizeControl={isPhone ? undefined : pageSizeControl}
      filters={filters}
      filterOptions={filterOptions}
      dynamicFilterKeys={dynamicFilterKeys}
      updateFilter={updateFilter}
      updateDynamicField={updateDynamicField}
      resetFilters={resetFilters}
    />
  );
  return (
    <section aria-label="Ticket Records" className="min-w-0 space-y-3">
      {(showHeading || canExport) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {showHeading && <h3 className="text-lg font-semibold">Ticket Records</h3>}
          {canExport && (
            <Button
              variant="outline"
              size="control-sm"
              className="ml-auto gap-2"
              disabled={!enabled || !userId || totalCount === 0 || exportRows.isPending}
              onClick={() => exportRows.mutate()}
            >
              <Download className="size-4" aria-hidden="true" />
              Export rows
            </Button>
          )}
        </div>
      )}
      <GlassCard className="min-w-0 p-0" aria-busy={isFetching}>
        {isPhone ? (
          <>
            <div className="border-border space-y-2 border-b px-4 py-3">
              {filterBar}
              <Select
                value={ordering ?? "default"}
                onValueChange={(value) => setOrdering(value === "default" ? undefined : value)}
              >
                <SelectTrigger aria-label="Sort tickets" controlSize="sm" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="default">Default order</SelectItem>
                  {columns
                    .filter((field) => SORTABLE_FIELDS.has(field))
                    .flatMap((field) => [
                      <SelectItem key={field} value={field}>
                        {labelFor(field)}, ascending
                      </SelectItem>,
                      <SelectItem key={`-${field}`} value={`-${field}`}>
                        {labelFor(field)}, descending
                      </SelectItem>,
                    ])}
                </SelectContent>
              </Select>
            </div>
            <TicketRecordCards
              columns={columns}
              results={results}
              message={message}
              onOpen={openTicket}
            />
            <TicketRecordsPagination
              page={page}
              pageSizeControl={pageSizeControl}
              totalCount={totalCount}
              totalPages={totalPages}
              rangeStart={rangeStart}
              rangeEnd={rangeEnd}
              isFetching={isFetching}
              isLoading={isLoading}
              setPage={setPage}
            />
          </>
        ) : (
          <div className="[&_[data-filter-toolbar]:has(>[data-ticket-records-filters])]:border-border [&_[data-filter-toolbar]:has(>[data-ticket-records-filters])]:mb-0! [&_[data-filter-toolbar]:has(>[data-ticket-records-filters])]:items-start [&_[data-filter-toolbar]:has(>[data-ticket-records-filters])]:border-b [&_[data-filter-toolbar]:has(>[data-ticket-records-filters])]:pb-3">
            <DataTable
              columns={desktopColumns}
              data={isError ? [] : results}
              getRowId={(row) => String(row.id)}
              embedded
              pageSize={pageSize}
              server={{
                search: filters.search ?? "",
                onSearchChange: (value) => updateFilter("search", value),
                page,
                total: totalCount,
                onPageChange: setPage,
                sort: { ordering, onToggle: toggleSort },
              }}
              toolbarActions={
                <div className="min-w-0 flex-1" data-ticket-records-filters="">
                  {filterBar}
                </div>
              }
              emptyMessage={message || emptyMessage}
            />
          </div>
        )}
      </GlassCard>
      {detail?.scope === scope && (
        <TicketRecordDetail
          ticket={detail.row}
          onClose={() => setDetail(undefined)}
          trigger={detail.trigger}
        />
      )}
    </section>
  );
};

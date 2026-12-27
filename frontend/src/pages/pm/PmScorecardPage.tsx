import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft, Download, FileText, Lock, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { currentBusinessDateISO } from "@/lib/date-format-utils";
import {
  getMonthRangeIso,
  shiftIsoDate,
  triggerBlobDownload,
  triggerCsvDownload,
} from "@/lib/pmLeaveUtils";
import {
  buildScorecardOverviewCsv,
  buildScorecardRecordsCsv,
  PM_RECORD_TYPE_LABELS,
  pmScorecardService,
  type PmGovernanceKind,
  type PmGovernanceRecord,
  type PmGovernanceRecordsParams,
} from "@/services/pmScorecardService";
import { pmMetricsService } from "@/services/pmMetricsService";
import { pmWorkspaceService } from "@/services/pmWorkspaceService";
import { PmRecordDetailDrawer } from "./PmRecordDetailDrawer";
import { PmScorecardOverview } from "./PmScorecardOverview";
import { PmScorecardRecords } from "./PmScorecardRecords";
import { PM_SCORECARD_STATUS_OPTIONS, type PeriodPreset } from "./pmScorecardFilters";
import { DEFAULT_SORT, sortScorecardRows, type SortState } from "./pmScorecardSort";

type ScorecardTab = "overview" | "records";

const PAGE_SIZE = 8;
const MAX_EXPORT_ROWS = 2_000;

function resolvePeriodRange(
  preset: PeriodPreset,
  todayIso: string,
  customFrom: string,
  customTo: string
): { from?: string; to?: string } {
  const [year, month] = todayIso.split("-").map(Number);
  if (preset === "all_time") return {};
  if (preset === "this_month") return getMonthRangeIso(year, month - 1);
  if (preset === "last_30d") return { from: shiftIsoDate(todayIso, -29), to: todayIso };
  if (preset === "last_90d") return { from: shiftIsoDate(todayIso, -89), to: todayIso };
  if (preset === "current_year") return { from: `${year}-01-01`, to: `${year}-12-31` };
  if (preset === "previous_year") return { from: `${year - 1}-01-01`, to: `${year - 1}-12-31` };
  return {
    ...(customFrom ? { from: customFrom } : {}),
    ...(customTo ? { to: customTo } : {}),
  };
}

const TYPES = ["meeting", "idle", "absence", "review", "pip", "promotion"] as const;
const PERIODS = [
  "all_time",
  "this_month",
  "last_30d",
  "last_90d",
  "current_year",
  "previous_year",
  "custom",
] as const;
const SORT_KEYS = ["name", "health", "waiting", "breaches", "tickets", "records"] as const;

/** The address is user input: anything it does not know falls back to the default. */
function readUrlState(params: URLSearchParams) {
  const oneOf = <T extends string>(key: string, allowed: readonly T[]) =>
    allowed.find((value) => value === params.get(key));
  const matching = (key: string, pattern: RegExp) => {
    const value = params.get(key);
    return value && pattern.test(value) ? value : undefined;
  };
  const type = oneOf("type", TYPES);
  const statuses = type ? (PM_SCORECARD_STATUS_OPTIONS[type] ?? []) : [];
  const sort = oneOf("sort", SORT_KEYS);
  return {
    manager: matching("manager", /^[1-9]\d*$/) ?? "all",
    type: type ?? ("all" as const),
    status: statuses.find((option) => option.value === params.get("status"))?.value ?? "all",
    period: oneOf("period", PERIODS) ?? "all_time",
    from: matching("from", /^\d{4}-\d{2}-\d{2}$/) ?? "",
    to: matching("to", /^\d{4}-\d{2}-\d{2}$/) ?? "",
    page: Number(matching("page", /^[1-9]\d*$/) ?? 1),
    sort: sort
      ? ({ key: sort, dir: params.get("dir") === "asc" ? "asc" : "desc" } as const)
      : DEFAULT_SORT,
  };
}

export function PmScorecardPage() {
  // Tab, filters, sort and page are kept in the address, so a link can open a
  // scoped view and Back from a Line Manager returns to it.
  const [searchParams, setSearchParams] = useSearchParams();
  const [initial] = useState(() => new URLSearchParams(searchParams));
  const [activeTab, setActiveTab] = useState<ScorecardTab>(
    initial.get("tab") === "records" ? "records" : "overview"
  );
  const [fromUrl] = useState(() => readUrlState(initial));
  const [managerFilter, setManagerFilter] = useState<string>(fromUrl.manager);
  const [typeFilter, setTypeFilter] = useState<"all" | PmGovernanceKind>(fromUrl.type);
  const [statusFilter, setStatusFilter] = useState<string>(fromUrl.status);
  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>(fromUrl.period);
  const [customFrom, setCustomFrom] = useState(fromUrl.from);
  const [customTo, setCustomTo] = useState(fromUrl.to);
  const [search, setSearch] = useState(initial.get("q") ?? "");
  const [debouncedSearch, setDebouncedSearch] = useState(initial.get("q") ?? "");
  const [page, setPage] = useState(fromUrl.page);
  const [isExporting, setIsExporting] = useState(false);
  const [selectedRecord, setSelectedRecord] = useState<PmGovernanceRecord | null>(null);
  const drawerFocusRef = useDialogFocus(selectedRecord !== null);
  const [overviewSort, setOverviewSort] = useState<SortState>(fromUrl.sort);

  useEffect(() => {
    const next = new URLSearchParams();
    const put = (key: string, value: string, fallback: string) => {
      if (value !== fallback) next.set(key, value);
    };
    put("tab", activeTab, "overview");
    put("manager", managerFilter, "all");
    put("type", typeFilter, "all");
    put("status", statusFilter, "all");
    put("period", periodPreset, "all_time");
    put("from", customFrom, "");
    put("to", customTo, "");
    put("q", debouncedSearch, "");
    put("page", String(page), "1");
    if (overviewSort.key !== DEFAULT_SORT.key || overviewSort.dir !== DEFAULT_SORT.dir) {
      next.set("sort", overviewSort.key);
      next.set("dir", overviewSort.dir);
    }
    if (next.toString() !== searchParams.toString()) setSearchParams(next, { replace: true });
  }, [
    activeTab,
    customFrom,
    customTo,
    debouncedSearch,
    managerFilter,
    overviewSort,
    page,
    periodPreset,
    searchParams,
    setSearchParams,
    statusFilter,
    typeFilter,
  ]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  const overviewQuery = useQuery({
    queryKey: ["pm", "scorecard", "overview"],
    queryFn: () => pmScorecardService.getOverview(),
  });

  // Shared with PmScorecardOverview through the same query keys: one fetch each.
  const queueQuery = useQuery({
    queryKey: ["pm", "workspace", "line-managers"],
    queryFn: pmWorkspaceService.getLineManagers,
  });
  const slaQuery = useQuery({
    queryKey: ["pm", "sla"],
    queryFn: pmMetricsService.getSla,
    // The screen itself says when this optional source is unavailable.
    meta: { silentError: true },
  });
  const ticketsQuery = useQuery({
    queryKey: ["pm", "tickets"],
    queryFn: pmMetricsService.getTickets,
    // The screen itself says when this optional source is unavailable.
    meta: { silentError: true },
  });

  const todayIso = overviewQuery.data?.business_today ?? currentBusinessDateISO();
  const currentYear = Number(todayIso.slice(0, 4));
  const managers = useMemo(() => overviewQuery.data?.line_managers ?? [], [overviewQuery.data]);
  const slaById = useMemo(
    () => new Map((slaQuery.data?.line_managers ?? []).map((row) => [row.id, row])),
    [slaQuery.data]
  );
  const ticketsById = useMemo(
    () => new Map((ticketsQuery.data?.line_managers ?? []).map((row) => [row.id, row])),
    [ticketsQuery.data]
  );
  const queueById = useMemo(
    () => new Map((queueQuery.data?.results ?? []).map((row) => [row.id, row])),
    [queueQuery.data]
  );
  const [queueOnly, setQueueOnly] = useState(false);
  const visibleManagers = useMemo(
    () =>
      sortScorecardRows(
        queueOnly
          ? managers.filter((row) => queueById.get(row.id)?.sla_status === "breached")
          : managers,
        overviewSort,
        slaById,
        ticketsById
      ),
    [managers, overviewSort, queueById, queueOnly, slaById, ticketsById]
  );
  const selectedManager = useMemo(
    () =>
      managerFilter === "all"
        ? null
        : (managers.find((lm) => String(lm.id) === managerFilter) ?? null),
    [managerFilter, managers]
  );

  const dateRange = useMemo(
    () => resolvePeriodRange(periodPreset, todayIso, customFrom, customTo),
    [customFrom, customTo, periodPreset, todayIso]
  );

  const recordFilterParams = useMemo<Omit<PmGovernanceRecordsParams, "page" | "page_size">>(
    () => ({
      ...(managerFilter !== "all" ? { line_manager_id: Number(managerFilter) } : {}),
      ...(typeFilter !== "all" ? { type: typeFilter } : {}),
      ...(statusFilter !== "all" ? { status: statusFilter } : {}),
      ...(dateRange.from ? { from: dateRange.from } : {}),
      ...(dateRange.to ? { to: dateRange.to } : {}),
      ...(debouncedSearch ? { search: debouncedSearch } : {}),
    }),
    [dateRange.from, dateRange.to, debouncedSearch, managerFilter, statusFilter, typeFilter]
  );

  const recordParams = useMemo<PmGovernanceRecordsParams>(
    () => ({
      page,
      page_size: PAGE_SIZE,
      ...recordFilterParams,
    }),
    [page, recordFilterParams]
  );

  const recordsQuery = useQuery({
    queryKey: ["pm", "scorecard", "records", recordParams],
    queryFn: () => pmScorecardService.getRecords(recordParams),
    enabled: activeTab === "records",
    placeholderData: keepPreviousData,
  });

  const records = useMemo(
    () => (recordsQuery.isPlaceholderData ? [] : (recordsQuery.data?.results ?? [])),
    [recordsQuery.data, recordsQuery.isPlaceholderData]
  );
  const totalCount = recordsQuery.isPlaceholderData ? 0 : (recordsQuery.data?.count ?? 0);
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  if (recordsQuery.isSuccess && !recordsQuery.isPlaceholderData && page > totalPages) {
    setPage(totalPages);
  }
  const startRow = totalCount === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const endRow = Math.min(totalCount, page * PAGE_SIZE);

  const statusOptions = typeFilter === "all" ? undefined : PM_SCORECARD_STATUS_OPTIONS[typeFilter];

  const handleTypeChange = (next: string) => {
    setTypeFilter(next as "all" | PmGovernanceKind);
    setStatusFilter("all");
    setPage(1);
  };

  const handleSearchChange = (value: string) => {
    setSearch(value);
    setPage(1);
  };

  const handleManagerFilterChange = (value: string) => {
    setManagerFilter(value);
    setPage(1);
  };

  const handleStatusChange = (value: string) => {
    setStatusFilter(value);
    setPage(1);
  };

  const handlePeriodChange = (value: string) => {
    setPeriodPreset(value as PeriodPreset);
    setPage(1);
  };

  const handleCustomFromChange = (value: string) => {
    setCustomFrom(value);
    if (value && customTo && customTo < value) setCustomTo(value);
    setPage(1);
  };

  const handleCustomToChange = (value: string) => {
    if (value && customFrom && value < customFrom) {
      setCustomFrom(value);
      setCustomTo(customFrom);
    } else {
      setCustomTo(value);
    }
    setPage(1);
  };

  const handleClearFilters = () => {
    setSearch("");
    setDebouncedSearch("");
    setTypeFilter("all");
    setStatusFilter("all");
    setPeriodPreset("all_time");
    setCustomFrom("");
    setCustomTo("");
    setPage(1);
  };

  const openSignalRecords = (
    nextType: PmGovernanceKind,
    nextStatus: string,
    nextPeriod: PeriodPreset
  ) => {
    setTypeFilter(nextType);
    setStatusFilter(nextStatus);
    setPeriodPreset(nextPeriod);
    setCustomFrom("");
    setCustomTo("");
    setSearch("");
    setDebouncedSearch("");
    setManagerFilter("all");
    setPage(1);
    setActiveTab("records");
  };

  const viewManagerRecords = (lineManagerId: number) => {
    setManagerFilter(String(lineManagerId));
    setPage(1);
    setActiveTab("records");
  };

  const activeFilterParts: string[] = [];
  if (typeFilter !== "all") {
    activeFilterParts.push(`Type: ${PM_RECORD_TYPE_LABELS[typeFilter]}`);
  }
  if (statusFilter !== "all") {
    const label =
      statusOptions?.find((o) => o.value === statusFilter)?.label ??
      statusFilter.replace(/_/g, " ");
    activeFilterParts.push(`Status: ${label}`);
  }
  if (periodPreset !== "all_time") {
    const periodLabel =
      periodPreset === "this_month"
        ? "This month"
        : periodPreset === "last_30d"
          ? "Last 30 days"
          : periodPreset === "last_90d"
            ? "Last 90 days"
            : periodPreset === "current_year"
              ? String(currentYear)
              : periodPreset === "previous_year"
                ? String(currentYear - 1)
                : "Custom range";
    activeFilterParts.push(`Period: ${periodLabel}`);
  }
  if (search.trim()) activeFilterParts.push(`Search: "${search.trim()}"`);

  const handleOverviewExport = () => {
    triggerCsvDownload(
      `pm-scorecard-overview-${todayIso}.csv`,
      buildScorecardOverviewCsv(visibleManagers, { slaById, ticketsById, queueById })
    );
  };

  const handleRecordsCsvExport = async () => {
    setIsExporting(true);
    try {
      const {
        rows: allMatching,
        totalCount: matchedTotal,
        truncated,
      } = await pmScorecardService.getAllRecords(recordFilterParams);
      triggerCsvDownload(
        `pm-scorecard-records-${todayIso}.csv`,
        buildScorecardRecordsCsv(allMatching)
      );
      if (truncated) {
        toast.warning(
          `Exported the first ${allMatching.length} of ${matchedTotal} matching records. Narrow filters to export the rest.`
        );
      }
    } catch {
      toast.error("Could not export governance records. Please retry.");
    } finally {
      setIsExporting(false);
    }
  };

  const handleRecordsWorkbookExport = async () => {
    setIsExporting(true);
    try {
      const { blob, filename } = await pmScorecardService.exportRecords(recordFilterParams);
      triggerBlobDownload(filename, blob);
    } catch (error) {
      toast.error(
        // Only the server's own explanation carries a cause; a bare network error is not for users.
        error instanceof Error && error.cause
          ? error.message
          : "Could not export governance records. Please retry."
      );
    } finally {
      setIsExporting(false);
    }
  };

  const exportDisabled =
    activeTab === "overview"
      ? visibleManagers.length === 0
      : totalCount === 0 ||
        recordsQuery.isError ||
        recordsQuery.isFetching ||
        recordsQuery.isPlaceholderData ||
        search.trim() !== debouncedSearch ||
        isExporting;

  return (
    <div className="space-y-5">
      <header className="space-y-2">
        <Link
          to="/pm/line-managers"
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs font-medium transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to Line Managers
        </Link>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-foreground text-page-title font-bold tracking-tight">
                PM Scorecard
              </h1>
              <Badge variant="outline" className="gap-1 text-xs font-normal">
                <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
                Read-only
              </Badge>
            </div>
            <p className="text-muted-foreground mt-0.5 text-xs">
              Governance signals and shared records for your paired Line Managers.
            </p>
          </div>
          {activeTab === "overview" ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={exportDisabled}
              onClick={handleOverviewExport}
              className="self-start sm:self-auto"
            >
              <Download className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              Export {queueOnly ? "filtered" : "all"} Line Managers CSV ({visibleManagers.length})
            </Button>
          ) : (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={exportDisabled}
                  className="self-start sm:self-auto"
                >
                  <Download className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                  {isExporting ? "Exporting…" : `Export records (${totalCount})`}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuLabel className="text-muted-foreground text-xs font-normal">
                  Records &amp; shared notes
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => void handleRecordsWorkbookExport()}>
                  Export records (.xlsx)
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void handleRecordsCsvExport()}>
                  {totalCount > MAX_EXPORT_ROWS
                    ? `Export first ${MAX_EXPORT_ROWS.toLocaleString()} of ${totalCount.toLocaleString()} records CSV`
                    : `Export records CSV (${totalCount})`}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </header>

      <Tabs
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as ScorecardTab)}
        variant="underline"
        layoutId="pm-scorecard-tabs"
      >
        <TabsList className="w-full">
          <TabsTrigger value="overview" className="gap-1.5">
            <Users className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Overview</span>
            {managers.length > 0 && (
              <Badge variant="secondary" className="font-mono text-xs tabular-nums">
                {managers.length}
              </Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="records" className="gap-1.5">
            <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Records &amp; shared notes</span>
            {totalCount > 0 && (
              <Badge variant="secondary" className="font-mono text-xs tabular-nums">
                {totalCount}
              </Badge>
            )}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="mt-4">
          <PmScorecardOverview
            overview={overviewQuery.data}
            isLoading={overviewQuery.isLoading}
            isError={overviewQuery.isError}
            onRetry={() => void overviewQuery.refetch()}
            onViewRecords={viewManagerRecords}
            onOpenSignalRecords={openSignalRecords}
            queueQuery={queueQuery}
            slaQuery={slaQuery}
            ticketsQuery={ticketsQuery}
            sortedManagers={visibleManagers}
            queueOnly={queueOnly}
            onToggleQueueOnly={() => setQueueOnly((current) => !current)}
            sort={overviewSort}
            onSortChange={setOverviewSort}
          />
        </TabsContent>

        <TabsContent value="records" className="mt-4">
          <PmScorecardRecords
            selectedManager={selectedManager}
            managers={managers}
            currentYear={currentYear}
            search={search}
            onSearchChange={handleSearchChange}
            managerFilter={managerFilter}
            onManagerFilterChange={handleManagerFilterChange}
            typeFilter={typeFilter}
            onTypeChange={handleTypeChange}
            statusFilter={statusFilter}
            onStatusChange={handleStatusChange}
            periodPreset={periodPreset}
            onPeriodChange={handlePeriodChange}
            customFrom={customFrom}
            customTo={customTo}
            onCustomFromChange={handleCustomFromChange}
            onCustomToChange={handleCustomToChange}
            activeFilterParts={activeFilterParts}
            onClearFilters={handleClearFilters}
            records={records}
            totalCount={totalCount}
            page={page}
            totalPages={totalPages}
            startRow={startRow}
            endRow={endRow}
            isLoading={recordsQuery.isLoading || recordsQuery.isPlaceholderData}
            isError={recordsQuery.isError}
            onRetry={() => void recordsQuery.refetch()}
            onPageChange={setPage}
            selectedRecord={selectedRecord}
            onSelectRecord={(record, trigger) => {
              drawerFocusRef.current =
                trigger ??
                (document.activeElement instanceof HTMLElement ? document.activeElement : null);
              setSelectedRecord(record);
            }}
          />
        </TabsContent>
      </Tabs>

      <PmRecordDetailDrawer
        record={selectedRecord}
        returnFocusRef={drawerFocusRef}
        onOpenChange={(open) => {
          if (!open) setSelectedRecord(null);
        }}
      />
    </div>
  );
}

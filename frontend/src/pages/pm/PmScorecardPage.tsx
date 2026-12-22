import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft, Download, FileText, Lock, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { currentBusinessDateISO } from "@/lib/date-format-utils";
import { getMonthRangeIso, shiftIsoDate, triggerCsvDownload } from "@/lib/pmLeaveUtils";
import {
  buildScorecardOverviewCsv,
  buildScorecardRecordsCsv,
  PM_RECORD_TYPE_LABELS,
  pmScorecardService,
  type PmGovernanceKind,
  type PmGovernanceRecord,
  type PmGovernanceRecordsParams,
} from "@/services/pmScorecardService";
import { PmRecordDetailDrawer } from "./PmRecordDetailDrawer";
import { PmScorecardOverview } from "./PmScorecardOverview";
import { PmScorecardRecords } from "./PmScorecardRecords";
import { PM_SCORECARD_STATUS_OPTIONS, type PeriodPreset } from "./pmScorecardFilters";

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

export function PmScorecardPage() {
  const [activeTab, setActiveTab] = useState<ScorecardTab>("overview");
  const [managerFilter, setManagerFilter] = useState<string>("all");
  const [typeFilter, setTypeFilter] = useState<"all" | PmGovernanceKind>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>("all_time");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [isExporting, setIsExporting] = useState(false);
  const [selectedRecord, setSelectedRecord] = useState<PmGovernanceRecord | null>(null);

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

  const todayIso = overviewQuery.data?.business_today ?? currentBusinessDateISO();
  const currentYear = Number(todayIso.slice(0, 4));
  const managers = useMemo(() => overviewQuery.data?.line_managers ?? [], [overviewQuery.data]);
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

  const records = useMemo(() => recordsQuery.data?.results ?? [], [recordsQuery.data]);
  const totalCount = recordsQuery.data?.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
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

  const handleExport = async () => {
    if (activeTab === "overview") {
      triggerCsvDownload(
        `pm-scorecard-overview-${todayIso}.csv`,
        buildScorecardOverviewCsv(managers)
      );
      return;
    }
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

  const exportDisabled =
    activeTab === "overview"
      ? managers.length === 0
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
              <h1 className="text-foreground text-xl font-bold tracking-tight">PM Scorecard</h1>
              <Badge variant="outline" className="gap-1 text-xs font-normal">
                <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
                Read-only
              </Badge>
            </div>
            <p className="text-muted-foreground mt-0.5 text-xs">
              Governance signals and shared records for your paired Line Managers.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={exportDisabled}
            onClick={handleExport}
            className="self-start sm:self-auto"
          >
            <Download className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            {activeTab === "overview"
              ? `Export overview CSV (${managers.length})`
              : isExporting
                ? "Exporting CSV…"
                : totalCount > MAX_EXPORT_ROWS
                  ? `Export first ${MAX_EXPORT_ROWS.toLocaleString()} of ${totalCount.toLocaleString()} records CSV`
                  : `Export records CSV (${totalCount})`}
          </Button>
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
            isLoading={recordsQuery.isLoading}
            isError={recordsQuery.isError}
            onRetry={() => void recordsQuery.refetch()}
            onPageChange={setPage}
            selectedRecord={selectedRecord}
            onSelectRecord={setSelectedRecord}
          />
        </TabsContent>
      </Tabs>

      <PmRecordDetailDrawer
        record={selectedRecord}
        onOpenChange={(open) => {
          if (!open) setSelectedRecord(null);
        }}
      />
    </div>
  );
}

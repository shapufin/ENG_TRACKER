import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  FileText,
  Lock,
  Users,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { Input } from "@/components/ui/input";
import { KpiStrip } from "@/components/ui/KpiStrip";
import { Label } from "@/components/ui/label";
import { SearchField } from "@/components/ui/SearchField";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  TABLE_ACTIONS_CELL_CLASS,
  TABLE_ACTIONS_HEAD_CLASS,
  TABLE_BODY_CELL_CLASS,
  TABLE_BODY_DIVIDER_CLASS,
  TABLE_HEAD_CELL_CLASS,
  TABLE_HEAD_ROW_CLASS,
  TABLE_ROW_HOVER_CLASS,
} from "@/components/ui/tableStyles";
import { currentBusinessDateISO } from "@/lib/date-format-utils";
import {
  formatShortDateRange,
  getInitials,
  getMonthRangeIso,
  shiftIsoDate,
  triggerCsvDownload,
} from "@/lib/pmLeaveUtils";
import { cn } from "@/lib/utils";
import { pmWorkspaceService } from "@/services/pmWorkspaceService";
import {
  PM_RECORD_TYPE_LABELS,
  buildScorecardOverviewCsv,
  buildScorecardRecordsCsv,
  pmScorecardService,
  type PmGovernanceKind,
  type PmGovernanceRecord,
  type PmGovernanceRecordsParams,
} from "@/services/pmScorecardService";
import { PmRecordDetailDrawer } from "./PmRecordDetailDrawer";

type ScorecardTab = "overview" | "records";
type PeriodPreset =
  | "all_time"
  | "this_month"
  | "last_30d"
  | "last_90d"
  | "current_year"
  | "previous_year"
  | "custom";

const PAGE_SIZE = 8;
const MAX_EXPORT_ROWS = 2_000;

const STATUS_OPTIONS_BY_TYPE: Partial<
  Record<PmGovernanceKind, Array<{ value: string; label: string }>>
> = {
  pip: [
    { value: "all", label: "All PIP statuses" },
    { value: "awaiting_approval", label: "Awaiting approval" },
    { value: "active", label: "Active / In progress" },
  ],
  absence: [
    { value: "all", label: "All absence statuses" },
    { value: "unaddressed", label: "Unaddressed" },
    { value: "addressed", label: "Addressed" },
  ],
  meeting: [
    { value: "all", label: "All meetings" },
    { value: "one_on_one", label: "1-on-1 meetings" },
    { value: "team_meeting", label: "Team / ops meetings" },
  ],
};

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

  const queueQuery = useQuery({
    queryKey: ["pm", "workspace", "line-managers"],
    queryFn: pmWorkspaceService.getLineManagers,
    enabled: activeTab === "overview",
  });
  const queueManagers = queueQuery.data?.results ?? [];
  const overThreshold = queueManagers.filter((manager) => manager.sla_status === "breached");
  const nearThreshold = queueManagers.filter((manager) => manager.sla_status === "near_sla");
  const unknownQueueStatus = queueManagers.some((manager) => manager.sla_status == null);
  const withinThreshold = queueManagers.filter((manager) => manager.sla_status === "healthy");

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

  const statusOptions = typeFilter === "all" ? undefined : STATUS_OPTIONS_BY_TYPE[typeFilter];

  const handleTypeChange = (next: string) => {
    setTypeFilter(next as "all" | PmGovernanceKind);
    setStatusFilter("all");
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

        <TabsContent value="overview" className="mt-4 space-y-5">
          {overviewQuery.isLoading ? (
            <div className="space-y-3" aria-busy="true" aria-label="Loading PM Scorecard overview">
              <div className="grid gap-3 sm:grid-cols-3">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="bg-muted h-24 animate-pulse rounded-xl" />
                ))}
              </div>
              <div className="bg-muted h-48 animate-pulse rounded-xl" />
            </div>
          ) : overviewQuery.isError ? (
            <ErrorCard
              title="Could not load PM Scorecard"
              message="Please retry to load governance signals for your paired teams."
              onRetry={() => void overviewQuery.refetch()}
            />
          ) : overviewQuery.data ? (
            <>
              <KpiStrip
                ariaLabel="Scorecard summary"
                items={[
                  {
                    id: "pending-leave",
                    label: "Pending LM leave",
                    value: String(overviewQuery.data.pending_leave_count),
                    subtext:
                      overviewQuery.data.oldest_pending_days !== null
                        ? `Oldest waiting ${overviewQuery.data.oldest_pending_days}d`
                        : "All caught up",
                    tone: overviewQuery.data.pending_leave_count > 0 ? "warning" : "default",
                  },
                  {
                    id: "paired-lms",
                    label: "Paired Line Managers",
                    value: String(managers.length),
                    subtext: "Active pairings only",
                  },
                  {
                    id: "shared-records",
                    label: "Governance records",
                    value: String(overviewQuery.data.total_records),
                    subtext: "Private 1-on-1 notes excluded",
                  },
                ]}
              />

              <section
                aria-label="Team approval queues"
                className="border-border bg-card space-y-2 rounded-xl border p-4 shadow-xs"
              >
                <h2 className="text-foreground text-sm font-semibold">Team approval queues</h2>
                <p className="text-muted-foreground text-xs">
                  Team requests awaiting each Line Manager's decision.
                </p>
                {queueQuery.isPending && !queueQuery.data ? (
                  <p className="text-muted-foreground text-xs" role="status">
                    Loading queue status…
                  </p>
                ) : queueQuery.isError && !queueQuery.data ? (
                  <p className="text-muted-foreground text-xs" role="alert">
                    Queue status is unavailable.{" "}
                    <Button
                      type="button"
                      variant="link"
                      size="sm"
                      onClick={() => void queueQuery.refetch()}
                    >
                      Retry
                    </Button>
                  </p>
                ) : queueManagers.length === 0 ? (
                  <p className="text-muted-foreground text-xs">
                    No paired Line Managers to assess.
                  </p>
                ) : (
                  <>
                    {queueQuery.isError && (
                      <p className="text-tone-warning-text text-xs" role="alert">
                        Refresh failed; showing the last loaded queue status.{" "}
                        <Button
                          type="button"
                          variant="link"
                          size="sm"
                          disabled={queueQuery.isFetching}
                          onClick={() => void queueQuery.refetch()}
                        >
                          {queueQuery.isFetching ? "Retrying…" : "Retry"}
                        </Button>
                      </p>
                    )}
                    <p className="text-muted-foreground text-xs">
                      {overThreshold.length} above threshold · {nearThreshold.length} approaching ·{" "}
                      {withinThreshold.length} within threshold
                      {unknownQueueStatus && " · some unavailable"}
                    </p>
                    <ul className="space-y-1 text-xs">
                      {[...overThreshold, ...nearThreshold].map((manager) => (
                        <li key={manager.id}>
                          <Link
                            className="text-primary underline"
                            to={`/pm/line-managers/${manager.id}`}
                          >
                            {manager.name}
                          </Link>
                          {manager.team_queue_count != null && (
                            <> · {manager.team_queue_count} pending</>
                          )}
                          {manager.sla_status === "breached" && manager.sla_threshold != null && (
                            <> · threshold {manager.sla_threshold}</>
                          )}
                          {manager.sla_status === "near_sla" && (
                            <> · oldest pending {manager.oldest_team_pending_days ?? "unknown"}d</>
                          )}
                        </li>
                      ))}
                    </ul>
                    {unknownQueueStatus && (
                      <p className="text-muted-foreground text-xs">
                        Queue status is unavailable for some Line Managers.
                      </p>
                    )}
                    {!overThreshold.length && !nearThreshold.length && !unknownQueueStatus && (
                      <p className="text-muted-foreground text-xs">
                        All paired Line Manager queues are within threshold.
                      </p>
                    )}
                  </>
                )}
              </section>

              <section
                aria-label="Needs attention"
                className="border-border bg-card space-y-3 rounded-xl border p-4 shadow-xs"
              >
                <div className="flex items-center gap-2">
                  <AlertTriangle className="text-muted-foreground h-4 w-4" aria-hidden="true" />
                  <h2 className="text-foreground text-sm font-semibold">Needs attention</h2>
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <button
                    type="button"
                    onClick={() => openSignalRecords("pip", "awaiting_approval", "all_time")}
                    className={cn(
                      "focus-visible:ring-primary/40 flex flex-col justify-between rounded-lg border p-3.5 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none",
                      overviewQuery.data.signals.pips_awaiting_approval > 0
                        ? "border-tone-danger-border bg-tone-danger-surface hover:opacity-90"
                        : "border-border bg-muted/30 hover:bg-accent/50"
                    )}
                  >
                    <span className="text-muted-foreground flex items-center gap-1.5 text-xs font-medium">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      PIPs awaiting decision
                    </span>
                    <div className="mt-2 flex items-end justify-between">
                      <span
                        className={cn(
                          "font-mono text-2xl font-semibold tabular-nums",
                          overviewQuery.data.signals.pips_awaiting_approval > 0
                            ? "text-tone-danger-text"
                            : "text-foreground"
                        )}
                      >
                        {overviewQuery.data.signals.pips_awaiting_approval}
                      </span>
                      <ArrowRight className="text-muted-foreground h-4 w-4" aria-hidden="true" />
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => openSignalRecords("absence", "unaddressed", "all_time")}
                    className={cn(
                      "focus-visible:ring-primary/40 flex flex-col justify-between rounded-lg border p-3.5 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none",
                      overviewQuery.data.signals.unaddressed_absences > 0
                        ? "border-tone-warning-border bg-tone-warning-surface hover:opacity-90"
                        : "border-border bg-muted/30 hover:bg-accent/50"
                    )}
                  >
                    <span className="text-muted-foreground flex items-center gap-1.5 text-xs font-medium">
                      <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      Unaddressed absences
                    </span>
                    <div className="mt-2 flex items-end justify-between">
                      <span
                        className={cn(
                          "font-mono text-2xl font-semibold tabular-nums",
                          overviewQuery.data.signals.unaddressed_absences > 0
                            ? "text-tone-warning-text"
                            : "text-foreground"
                        )}
                      >
                        {overviewQuery.data.signals.unaddressed_absences}
                      </span>
                      <ArrowRight className="text-muted-foreground h-4 w-4" aria-hidden="true" />
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => openSignalRecords("idle", "all", "this_month")}
                    className="border-border bg-muted/30 hover:bg-accent/50 focus-visible:ring-primary/40 flex flex-col justify-between rounded-lg border p-3.5 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none"
                  >
                    <span className="text-muted-foreground flex items-center gap-1.5 text-xs font-medium">
                      <Users className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      Members flagged idle
                    </span>
                    <div className="mt-2 flex items-end justify-between">
                      <span className="text-foreground font-mono text-2xl font-semibold tabular-nums">
                        {overviewQuery.data.signals.idle_this_month}
                      </span>
                      <ArrowRight className="text-muted-foreground h-4 w-4" aria-hidden="true" />
                    </div>
                  </button>
                </div>
              </section>

              <section
                aria-label="Paired Line Managers scorecard"
                className="border-border bg-card overflow-hidden rounded-xl border shadow-xs"
              >
                <div className="border-border/70 flex items-center justify-between border-b px-4 py-3 sm:px-5">
                  <h2 className="text-foreground text-base font-semibold">Paired Line Managers</h2>
                  <Badge variant="secondary" className="font-mono text-xs tabular-nums">
                    {managers.length}
                  </Badge>
                </div>
                {managers.length === 0 ? (
                  <p className="text-muted-foreground px-5 py-10 text-center text-sm">
                    No Line Managers paired with your account yet.
                  </p>
                ) : (
                  <>
                    <div className="hidden overflow-x-auto md:block">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className={TABLE_HEAD_ROW_CLASS}>
                            <th className={TABLE_HEAD_CELL_CLASS}>Line Manager</th>
                            <th className={TABLE_HEAD_CELL_CLASS}>Team size</th>
                            <th className={TABLE_HEAD_CELL_CLASS}>Records</th>
                            <th className={TABLE_HEAD_CELL_CLASS}>Open idle</th>
                            <th className={TABLE_HEAD_CELL_CLASS}>Unaddressed absences</th>
                            <th className={TABLE_HEAD_CELL_CLASS}>Active PIPs</th>
                            <th className={cn(TABLE_HEAD_CELL_CLASS, TABLE_ACTIONS_HEAD_CLASS)}>
                              Action
                            </th>
                          </tr>
                        </thead>
                        <tbody className={TABLE_BODY_DIVIDER_CLASS}>
                          {managers.map((lm) => (
                            <tr key={lm.id} className={TABLE_ROW_HOVER_CLASS}>
                              <td className={TABLE_BODY_CELL_CLASS}>
                                <div className="flex items-center gap-2.5">
                                  <span
                                    aria-hidden="true"
                                    className="bg-muted text-foreground flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                                  >
                                    {getInitials(lm.name)}
                                  </span>
                                  <div className="min-w-0">
                                    <Link
                                      to={`/pm/line-managers/${lm.id}`}
                                      className="text-foreground hover:text-primary block truncate font-medium hover:underline"
                                    >
                                      {lm.name}
                                    </Link>
                                    <p className="text-muted-foreground truncate text-xs">
                                      {lm.team_name ?? "No team assigned"} · {lm.team_size} member
                                      {lm.team_size === 1 ? "" : "s"}
                                    </p>
                                  </div>
                                </div>
                              </td>
                              <td className={cn(TABLE_BODY_CELL_CLASS, "font-mono tabular-nums")}>
                                {lm.team_size}
                              </td>
                              <td className={cn(TABLE_BODY_CELL_CLASS, "font-mono tabular-nums")}>
                                {lm.record_count}
                              </td>
                              <td className={cn(TABLE_BODY_CELL_CLASS, "font-mono tabular-nums")}>
                                {lm.open_idle_count}
                              </td>
                              <td className={cn(TABLE_BODY_CELL_CLASS, "font-mono tabular-nums")}>
                                {lm.unaddressed_absence_count}
                              </td>
                              <td className={cn(TABLE_BODY_CELL_CLASS, "font-mono tabular-nums")}>
                                {lm.active_pip_count}
                                {lm.awaiting_pip_count > 0 && (
                                  <span className="text-muted-foreground text-xs">
                                    {" "}
                                    +{lm.awaiting_pip_count} awaiting
                                  </span>
                                )}
                              </td>
                              <td className={cn(TABLE_BODY_CELL_CLASS, TABLE_ACTIONS_CELL_CLASS)}>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    setManagerFilter(String(lm.id));
                                    setPage(1);
                                    setActiveTab("records");
                                  }}
                                >
                                  View records
                                </Button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="divide-border/50 divide-y md:hidden">
                      {managers.map((lm) => (
                        <div key={lm.id} className="space-y-2 p-4">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <Link
                                to={`/pm/line-managers/${lm.id}`}
                                className="text-primary text-sm font-medium hover:underline"
                              >
                                {lm.name}
                              </Link>
                              <p className="text-muted-foreground text-xs">
                                {lm.team_name ?? "No team assigned"} · {lm.team_size} members
                              </p>
                            </div>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setManagerFilter(String(lm.id));
                                setPage(1);
                                setActiveTab("records");
                              }}
                            >
                              Records
                            </Button>
                          </div>
                          <p className="text-muted-foreground font-mono text-xs tabular-nums">
                            {lm.record_count} records · {lm.open_idle_count} idle ·{" "}
                            {lm.unaddressed_absence_count} absences · {lm.active_pip_count} active
                            PIPs
                            {lm.awaiting_pip_count > 0 && ` · ${lm.awaiting_pip_count} awaiting`}
                          </p>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </section>
            </>
          ) : null}
        </TabsContent>

        <TabsContent value="records" className="mt-4 space-y-4">
          {selectedManager && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <p className="text-muted-foreground">
                Scoped to{" "}
                <span className="text-foreground font-medium">{selectedManager.name}</span>
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setManagerFilter("all");
                  setPage(1);
                }}
              >
                All Line Managers
              </Button>
            </div>
          )}

          <section
            aria-label="Records filters"
            className="border-border bg-card space-y-3 rounded-xl border p-4 shadow-xs"
          >
            <div className="flex flex-wrap items-center gap-2">
              <SearchField
                aria-label="Search governance records"
                placeholder="Search title, person, team, summary..."
                value={search}
                onChange={(value) => {
                  setSearch(value);
                  setPage(1);
                }}
                className="w-full sm:w-64"
              />
              <Select
                value={managerFilter}
                onValueChange={(value) => {
                  setManagerFilter(value);
                  setPage(1);
                }}
              >
                <SelectTrigger aria-label="Line Manager filter" className="w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Line Managers</SelectItem>
                  {managers.map((lm) => (
                    <SelectItem key={lm.id} value={String(lm.id)}>
                      {lm.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={typeFilter} onValueChange={handleTypeChange}>
                <SelectTrigger aria-label="Record type filter" className="w-36">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All types</SelectItem>
                  <SelectItem value="meeting">Meeting</SelectItem>
                  <SelectItem value="idle">Idle</SelectItem>
                  <SelectItem value="absence">Absence</SelectItem>
                  <SelectItem value="review">Review</SelectItem>
                  <SelectItem value="pip">PIP</SelectItem>
                  <SelectItem value="promotion">Promotion</SelectItem>
                </SelectContent>
              </Select>
              {statusOptions && (
                <Select
                  value={statusFilter}
                  onValueChange={(value) => {
                    setStatusFilter(value);
                    setPage(1);
                  }}
                >
                  <SelectTrigger aria-label="Status filter" className="w-44">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {statusOptions.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              <Select
                value={periodPreset}
                onValueChange={(value) => {
                  setPeriodPreset(value as PeriodPreset);
                  setPage(1);
                }}
              >
                <SelectTrigger aria-label="Period filter" className="w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all_time">All time</SelectItem>
                  <SelectItem value="this_month">This month</SelectItem>
                  <SelectItem value="last_30d">Last 30 days</SelectItem>
                  <SelectItem value="last_90d">Last 90 days</SelectItem>
                  <SelectItem value="current_year">{currentYear}</SelectItem>
                  <SelectItem value="previous_year">{currentYear - 1}</SelectItem>
                  <SelectItem value="custom">Custom range</SelectItem>
                </SelectContent>
              </Select>
              {activeFilterParts.length > 0 && (
                <Button type="button" variant="ghost" size="sm" onClick={handleClearFilters}>
                  <X className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                  Clear filters
                </Button>
              )}
            </div>

            {periodPreset === "custom" && (
              <div className="flex flex-wrap items-end gap-2">
                <div className="space-y-1">
                  <Label htmlFor="pm-scorecard-from" className="text-muted-foreground text-xs">
                    From
                  </Label>
                  <Input
                    id="pm-scorecard-from"
                    type="date"
                    value={customFrom}
                    onChange={(e) => handleCustomFromChange(e.target.value)}
                    className="w-36 font-mono text-xs tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="pm-scorecard-to" className="text-muted-foreground text-xs">
                    To
                  </Label>
                  <Input
                    id="pm-scorecard-to"
                    type="date"
                    value={customTo}
                    onChange={(e) => handleCustomToChange(e.target.value)}
                    className="w-36 font-mono text-xs tabular-nums"
                  />
                </div>
              </div>
            )}

            {activeFilterParts.length > 0 && (
              <p className="text-muted-foreground text-xs">
                Active filters: {activeFilterParts.join(" · ")}
              </p>
            )}
          </section>

          <section
            aria-label="Governance records"
            className="border-border bg-card overflow-hidden rounded-xl border shadow-xs"
          >
            {recordsQuery.isLoading ? (
              <div className="space-y-3 p-5" aria-busy="true" aria-label="Loading records">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="bg-muted h-12 animate-pulse rounded-md" />
                ))}
              </div>
            ) : recordsQuery.isError ? (
              <div className="p-4">
                <ErrorCard
                  title="Could not load governance records"
                  message="Please retry to fetch shared governance records."
                  onRetry={() => void recordsQuery.refetch()}
                />
              </div>
            ) : records.length === 0 ? (
              <div className="space-y-2 px-5 py-10 text-center">
                <p className="text-foreground text-sm font-medium">
                  No governance records match the active filters.
                </p>
                {activeFilterParts.length > 0 && (
                  <Button type="button" size="sm" variant="outline" onClick={handleClearFilters}>
                    Clear filters
                  </Button>
                )}
              </div>
            ) : (
              <>
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className={TABLE_HEAD_ROW_CLASS}>
                        <th className={TABLE_HEAD_CELL_CLASS}>Date</th>
                        <th className={TABLE_HEAD_CELL_CLASS}>Type</th>
                        <th className={TABLE_HEAD_CELL_CLASS}>
                          {selectedManager ? "Person" : "Person / Line Manager"}
                        </th>
                        <th className={TABLE_HEAD_CELL_CLASS}>Record</th>
                        <th className={TABLE_HEAD_CELL_CLASS}>Status</th>
                        <th className={cn(TABLE_HEAD_CELL_CLASS, TABLE_ACTIONS_HEAD_CLASS)}>
                          View
                        </th>
                      </tr>
                    </thead>
                    <tbody className={TABLE_BODY_DIVIDER_CLASS}>
                      {records.map((rec) => {
                        const isSelected = selectedRecord?.id === rec.id;
                        return (
                          <tr
                            key={rec.id}
                            className={cn(TABLE_ROW_HOVER_CLASS, isSelected && "bg-accent/50")}
                          >
                            <td
                              className={cn(
                                TABLE_BODY_CELL_CLASS,
                                "font-mono text-xs whitespace-nowrap tabular-nums"
                              )}
                            >
                              {formatShortDateRange(rec.recorded_date, rec.recorded_date)}
                            </td>
                            <td className={TABLE_BODY_CELL_CLASS}>
                              <Badge variant="outline" className="text-xs whitespace-nowrap">
                                {PM_RECORD_TYPE_LABELS[rec.kind]}
                                {rec.is_one_on_one ? " · 1-on-1" : ""}
                              </Badge>
                            </td>
                            <td className={TABLE_BODY_CELL_CLASS}>
                              <p className="text-foreground font-medium">{rec.person_name}</p>
                              {!selectedManager && (
                                <p className="text-muted-foreground text-xs">
                                  {rec.line_manager_name}
                                </p>
                              )}
                            </td>
                            <td className={TABLE_BODY_CELL_CLASS}>
                              <div className="flex items-center gap-1.5">
                                <span className="text-foreground font-medium">{rec.title}</span>
                                {rec.shared_summary === null && (
                                  <Lock
                                    role="img"
                                    className="text-muted-foreground h-3.5 w-3.5 shrink-0"
                                    aria-label="Summary restricted or unavailable"
                                  />
                                )}
                              </div>
                            </td>
                            <td className={TABLE_BODY_CELL_CLASS}>
                              <Badge variant="secondary" className="text-xs whitespace-nowrap">
                                {rec.status_label}
                              </Badge>
                            </td>
                            <td className={cn(TABLE_BODY_CELL_CLASS, TABLE_ACTIONS_CELL_CLASS)}>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                aria-label={`View ${rec.title}`}
                                onClick={() => setSelectedRecord(rec)}
                              >
                                View
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="divide-border/50 divide-y md:hidden">
                  {records.map((rec) => (
                    <div key={rec.id} className="space-y-2 p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="outline" className="text-xs">
                            {PM_RECORD_TYPE_LABELS[rec.kind]}
                            {rec.is_one_on_one ? " · 1-on-1" : ""}
                          </Badge>
                          <Badge variant="secondary" className="text-xs">
                            {rec.status_label}
                          </Badge>
                        </div>
                        <span className="text-muted-foreground font-mono text-xs tabular-nums">
                          {formatShortDateRange(rec.recorded_date, rec.recorded_date)}
                        </span>
                      </div>
                      <p className="text-foreground flex items-center gap-1.5 text-sm font-medium">
                        {rec.title}
                        {rec.shared_summary === null && (
                          <Lock
                            role="img"
                            className="text-muted-foreground h-3.5 w-3.5 shrink-0"
                            aria-label="Summary restricted or unavailable"
                          />
                        )}
                      </p>
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-muted-foreground">
                          {rec.person_name}
                          {!selectedManager ? ` · ${rec.line_manager_name}` : ""}
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          aria-label={`View ${rec.title}`}
                          onClick={() => setSelectedRecord(rec)}
                        >
                          View
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="border-border/70 flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2.5 text-xs sm:px-5">
                  <span className="text-muted-foreground font-mono tabular-nums">
                    Showing {startRow}–{endRow} of {totalCount} · Page {page} of {totalPages}
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      <ChevronLeft className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                      Previous
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={page >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    >
                      Next
                      <ChevronRight className="ml-1 h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              </>
            )}
          </section>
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

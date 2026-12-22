import { useCallback, useMemo, useState } from "react";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  Clock,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { KpiStrip } from "@/components/ui/KpiStrip";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  TABLE_ACTIONS_CELL_CLASS,
  TABLE_BODY_CELL_CLASS,
  TABLE_BODY_DIVIDER_CLASS,
  TABLE_HEAD_CELL_CLASS,
  TABLE_HEAD_ROW_CLASS,
  TABLE_ROW_HOVER_CLASS,
} from "@/components/ui/tableStyles";
import { toneTextClass, type Tone } from "@/components/ui/tone";
import { cn } from "@/lib/utils";
import { getInitials } from "@/lib/pmLeaveUtils";
import {
  pmMetricsService,
  type PmSlaLineManager,
  type PmSlaResponse,
  type PmSlaTypeTally,
  type PmTicketsLineManager,
} from "@/services/pmMetricsService";
import {
  pmWorkspaceService,
  type PmLineManagerSummary,
  type PmSlaDayPoint,
} from "@/services/pmWorkspaceService";
import type {
  PmGovernanceKind,
  PmScorecardLineManagerRow,
  PmScorecardOverview as PmScorecardOverviewData,
} from "@/services/pmScorecardService";
import type { PeriodPreset } from "./pmScorecardFilters";

type SortKey = "name" | "health" | "waiting" | "breaches" | "tickets" | "records";
type SortDir = "asc" | "desc";
interface SortState {
  key: SortKey;
  dir: SortDir;
}
type MetricPhase = "loading" | "error" | "ready";

const SORT_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "breaches:desc", label: "Most breaches" },
  { value: "breaches:asc", label: "Fewest breaches" },
  { value: "name:asc", label: "Name A–Z" },
  { value: "name:desc", label: "Name Z–A" },
  { value: "health:desc", label: "Highest on-time first" },
  { value: "health:asc", label: "Lowest on-time first" },
  { value: "waiting:desc", label: "Most waiting" },
  { value: "waiting:asc", label: "Least waiting" },
  { value: "tickets:desc", label: "Most tickets resolved" },
  { value: "tickets:asc", label: "Fewest tickets resolved" },
  { value: "records:desc", label: "Most records" },
  { value: "records:asc", label: "Fewest records" },
];

interface PmScorecardOverviewProps {
  overview: PmScorecardOverviewData | undefined;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  onViewRecords: (lineManagerId: number) => void;
  onOpenSignalRecords: (type: PmGovernanceKind, status: string, period: PeriodPreset) => void;
}

function MetricLoading() {
  return (
    <span className="text-muted-foreground text-xs" role="status">
      Loading…
    </span>
  );
}

function MetricUnavailable({ onRetry, fetching }: { onRetry: () => void; fetching: boolean }) {
  return (
    <span className="inline-flex items-center gap-1">
      <span className="text-muted-foreground text-xs">Unavailable</span>
      <Button
        type="button"
        variant="link"
        size="sm"
        disabled={fetching}
        onClick={onRetry}
        className="h-auto p-0 text-xs"
      >
        {fetching ? "Retrying…" : "Retry"}
      </Button>
    </span>
  );
}

function MetricDash() {
  return <span className="text-muted-foreground">—</span>;
}

/** Breaches and coverage beside a ticket total, so a partial total never looks complete. */
function TicketNotes({ row }: { row: PmTicketsLineManager }) {
  const breaches = row.sla_breaches;
  return (
    <>
      <span className={cn("ml-1", breaches ? toneTextClass.danger : "text-muted-foreground")}>
        ·{" "}
        {breaches == null ? "SLA unknown" : `${breaches} ${breaches === 1 ? "breach" : "breaches"}`}
      </span>
      {row.employees_with_data < row.team_size && (
        <span className="text-muted-foreground block text-xs">
          {row.employees_with_data} of {row.team_size} people uploaded
        </span>
      )}
    </>
  );
}

function SortableColumnHeader({
  label,
  sortKey,
  sort,
  onSort,
  alignRight = false,
}: {
  label: string;
  sortKey: SortKey;
  sort: SortState;
  onSort: (key: SortKey) => void;
  alignRight?: boolean;
}) {
  const isActive = sort.key === sortKey;
  const Icon = isActive ? (sort.dir === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
  return (
    <th
      className={cn(TABLE_HEAD_CELL_CLASS, alignRight && "text-right")}
      aria-sort={isActive ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
    >
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className="focus-visible:ring-focus inline-flex items-center gap-1 rounded-sm focus-visible:ring-2 focus-visible:outline-none"
      >
        <span>{label}</span>
        <Icon
          aria-hidden="true"
          className={cn("h-3.5 w-3.5", isActive ? "opacity-100" : "opacity-40")}
        />
      </button>
    </th>
  );
}

interface DecisionHealth {
  pct: number;
  word: string;
  tone: Tone;
  typeSubtext: string | null;
}

function decisionHealth(sla: PmSlaLineManager): DecisionHealth | null {
  if (sla.on_time_pct == null) return null;
  const pct = sla.on_time_pct;
  const overdue = sla.overdue_now > 0;
  const word = overdue ? "Overdue now" : pct >= 90 ? "On track" : pct >= 75 ? "Watch" : "At risk";
  const tone: Tone = overdue || pct < 75 ? "danger" : pct < 90 ? "warning" : "success";
  const judged = sla.types.leave.judged + sla.types.overtime.judged + sla.types.standby.judged;
  const fmt = (t: PmSlaTypeTally) => (t.on_time_pct == null ? "—" : `${t.on_time_pct}%`);
  const typeSubtext =
    judged > 0
      ? `Leave ${fmt(sla.types.leave)} · Overtime ${fmt(sla.types.overtime)} · Standby ${fmt(sla.types.standby)}`
      : null;
  return { pct, word, tone, typeSubtext };
}

function TrendCell({ points }: { points: PmSlaDayPoint[] }) {
  if (points.length === 0) return <MetricDash />;
  const max = Math.max(1, ...points.map((p) => p.pending_count));
  const peak = Math.max(...points.map((p) => p.pending_count));
  const daysOverLimit = points.filter((p) => p.breached).length;
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <span className="sr-only">
        {`14-day queue: peak ${peak} pending, ${daysOverLimit} ${daysOverLimit === 1 ? "day" : "days"} above the queue limit`}
      </span>
      <span aria-hidden="true" className="flex h-6 items-end gap-[2px]">
        {points.map((point) => (
          <span
            key={point.date}
            className={cn(
              "w-1 rounded-t-[1px]",
              point.breached
                ? "bg-tone-danger-text"
                : point.pending_count > 0
                  ? "bg-muted-foreground/55"
                  : "bg-border/70"
            )}
            style={{ height: `${Math.max(8, (point.pending_count / max) * 100)}%` }}
          />
        ))}
      </span>
    </span>
  );
}

type SlaQuery = UseQueryResult<PmSlaResponse>;

function YourDecisionsStrip({ slaQuery }: { slaQuery: SlaQuery }) {
  const data = slaQuery.data;
  if (!data) {
    if (slaQuery.isPending) {
      return (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-busy="true">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="bg-muted h-24 animate-pulse rounded-xl" />
          ))}
        </div>
      );
    }
    return (
      <MetricUnavailable onRetry={() => void slaQuery.refetch()} fetching={slaQuery.isFetching} />
    );
  }
  const own = data.own_decisions;
  const oldest = own.oldest_waiting_days;
  return (
    <KpiStrip
      ariaLabel="Your decisions summary"
      items={[
        {
          id: "pending-yours",
          label: "Pending yours",
          value: String(own.open),
          subtext: own.open > 0 ? "open" : "All clear",
          tone: own.open > 0 ? "warning" : "success",
        },
        {
          id: "oldest-pending",
          label: "Oldest pending",
          value: oldest != null ? `${oldest}d` : "—",
          subtext:
            own.overdue_now > 0
              ? `${own.overdue_now} overdue`
              : own.open === 0
                ? "Clear"
                : "Within deadline",
          tone: own.overdue_now > 0 ? "danger" : "default",
        },
        {
          id: "breaches-by-you",
          label: "Breaches by you",
          value: String(own.breaches),
          subtext: `${own.overdue_now} open now`,
          tone: own.breaches > 0 ? "danger" : "success",
        },
        {
          id: "decided",
          label: "Decided (30d)",
          value: String(own.decided),
          subtext: own.on_time_pct != null ? `${own.on_time_pct}% on time` : "No decisions yet",
        },
      ]}
    />
  );
}

function phaseOf(query: { data: unknown; isError: boolean }): MetricPhase {
  if (query.data != null) return "ready";
  return query.isError ? "error" : "loading";
}

export function PmScorecardOverview({
  overview,
  isLoading,
  isError,
  onRetry,
  onViewRecords,
  onOpenSignalRecords,
}: PmScorecardOverviewProps) {
  const [sort, setSort] = useState<SortState>({ key: "breaches", dir: "desc" });

  const queueQuery = useQuery({
    queryKey: ["pm", "workspace", "line-managers"],
    queryFn: pmWorkspaceService.getLineManagers,
  });
  const slaQuery = useQuery({
    queryKey: ["pm", "sla"],
    queryFn: pmMetricsService.getSla,
  });
  const ticketsQuery = useQuery({
    queryKey: ["pm", "tickets"],
    queryFn: pmMetricsService.getTickets,
  });

  const queueManagers: PmLineManagerSummary[] = useMemo(
    () => queueQuery.data?.results ?? [],
    [queueQuery.data]
  );
  const overThreshold = queueManagers.filter((manager) => manager.sla_status === "breached");
  const nearThreshold = queueManagers.filter((manager) => manager.sla_status === "near_sla");
  const unknownQueueStatus = queueManagers.some((manager) => manager.sla_status == null);
  const withinThreshold = queueManagers.filter((manager) => manager.sla_status === "healthy");

  const managers = useMemo(() => overview?.line_managers ?? [], [overview]);

  const slaById = useMemo(
    () => new Map((slaQuery.data?.line_managers ?? []).map((row) => [row.id, row])),
    [slaQuery.data]
  );
  const ticketsById = useMemo(
    () => new Map((ticketsQuery.data?.line_managers ?? []).map((row) => [row.id, row])),
    [ticketsQuery.data]
  );
  const trendById = useMemo(
    () =>
      new Map(
        queueManagers.map((manager) => [manager.id, (manager.sla_series_30d ?? []).slice(-14)])
      ),
    [queueManagers]
  );

  const slaPhase = phaseOf(slaQuery);
  const ticketsPhase = phaseOf(ticketsQuery);

  const metricValue = useCallback(
    (lm: PmScorecardLineManagerRow, key: SortKey): number | null => {
      const sla = slaById.get(lm.id);
      const tickets = ticketsById.get(lm.id);
      switch (key) {
        case "health":
          return sla?.on_time_pct ?? null;
        case "waiting":
          return sla?.waiting ?? null;
        case "breaches":
          return sla?.breaches ?? null;
        case "tickets":
          return tickets?.resolved ?? null;
        case "records":
          return lm.record_count;
        default:
          return null;
      }
    },
    [slaById, ticketsById]
  );

  const sortedManagers = useMemo(() => {
    const dirMul = sort.dir === "asc" ? 1 : -1;
    return [...managers].sort((a, b) => {
      if (sort.key === "name") {
        return a.name.localeCompare(b.name) * dirMul;
      }
      const va = metricValue(a, sort.key);
      const vb = metricValue(b, sort.key);
      if (va == null && vb == null) return a.name.localeCompare(b.name);
      if (va == null) return 1;
      if (vb == null) return -1;
      if (va !== vb) return (va - vb) * dirMul;
      return a.name.localeCompare(b.name);
    });
  }, [managers, sort, metricValue]);

  const handleSort = (key: SortKey) => {
    setSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === "asc" ? "desc" : "asc" }
        : { key, dir: key === "name" ? "asc" : "desc" }
    );
  };

  const handleMobileSort = (value: string) => {
    const [key, dir] = value.split(":") as [SortKey, SortDir];
    setSort({ key, dir });
  };

  if (isLoading) {
    return (
      <div className="space-y-3" aria-busy="true" aria-label="Loading PM Scorecard overview">
        <div className="grid gap-3 sm:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="bg-muted h-24 animate-pulse rounded-xl" />
          ))}
        </div>
        <div className="bg-muted h-48 animate-pulse rounded-xl" />
      </div>
    );
  }

  if (isError || !overview) {
    return (
      <ErrorCard
        title="Could not load PM Scorecard"
        message="Please retry to load governance signals for your paired teams."
        onRetry={onRetry}
      />
    );
  }

  return (
    <div className="space-y-5">
      <KpiStrip
        ariaLabel="Scorecard summary"
        items={[
          {
            id: "paired-lms",
            label: "Paired Line Managers",
            value: String(managers.length),
            subtext: "Active pairings only",
          },
          {
            id: "shared-records",
            label: "Governance records",
            value: String(overview.total_records),
            subtext: "Private 1-on-1 notes excluded",
          },
        ]}
      />

      <section aria-label="Your decisions" className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-foreground text-sm font-semibold">Your decisions</h2>
          {slaQuery.data && (
            <p className="text-muted-foreground text-xs">
              Rolling {slaQuery.data.window_days}-day window · Line Manager leave only · due within{" "}
              {slaQuery.data.own_decisions.deadline_working_days} working days
            </p>
          )}
        </div>
        <YourDecisionsStrip slaQuery={slaQuery} />
      </section>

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
          <p className="text-muted-foreground text-xs">No paired Line Managers to assess.</p>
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
                  <Link className="text-primary underline" to={`/pm/line-managers/${manager.id}`}>
                    {manager.name}
                  </Link>
                  {manager.team_queue_count != null && <> · {manager.team_queue_count} pending</>}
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
            onClick={() => onOpenSignalRecords("pip", "awaiting_approval", "all_time")}
            className={cn(
              "focus-visible:ring-primary/40 flex flex-col justify-between rounded-lg border p-3.5 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none",
              overview.signals.pips_awaiting_approval > 0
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
                  overview.signals.pips_awaiting_approval > 0
                    ? "text-tone-danger-text"
                    : "text-foreground"
                )}
              >
                {overview.signals.pips_awaiting_approval}
              </span>
              <ArrowRight className="text-muted-foreground h-4 w-4" aria-hidden="true" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => onOpenSignalRecords("absence", "unaddressed", "all_time")}
            className={cn(
              "focus-visible:ring-primary/40 flex flex-col justify-between rounded-lg border p-3.5 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none",
              overview.signals.unaddressed_absences > 0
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
                  overview.signals.unaddressed_absences > 0
                    ? "text-tone-warning-text"
                    : "text-foreground"
                )}
              >
                {overview.signals.unaddressed_absences}
              </span>
              <ArrowRight className="text-muted-foreground h-4 w-4" aria-hidden="true" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => onOpenSignalRecords("idle", "all", "this_month")}
            className="border-border bg-muted/30 hover:bg-accent/50 focus-visible:ring-primary/40 flex flex-col justify-between rounded-lg border p-3.5 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none"
          >
            <span className="text-muted-foreground flex items-center gap-1.5 text-xs font-medium">
              <Users className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Members flagged idle
            </span>
            <div className="mt-2 flex items-end justify-between">
              <span className="text-foreground font-mono text-2xl font-semibold tabular-nums">
                {overview.signals.idle_this_month}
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
            <div className="border-border/50 flex items-center justify-between gap-2 border-b px-4 py-2 md:hidden">
              <span className="text-muted-foreground text-xs">Sort managers</span>
              <Select value={`${sort.key}:${sort.dir}`} onValueChange={handleMobileSort}>
                <SelectTrigger aria-label="Sort managers" className="w-48">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SORT_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className={TABLE_HEAD_ROW_CLASS}>
                    <SortableColumnHeader
                      label="Line Manager"
                      sortKey="name"
                      sort={sort}
                      onSort={handleSort}
                    />
                    <SortableColumnHeader
                      label="Decision health"
                      sortKey="health"
                      sort={sort}
                      onSort={handleSort}
                    />
                    <SortableColumnHeader
                      label="Waiting on them"
                      sortKey="waiting"
                      sort={sort}
                      onSort={handleSort}
                      alignRight
                    />
                    <SortableColumnHeader
                      label="Breaches"
                      sortKey="breaches"
                      sort={sort}
                      onSort={handleSort}
                      alignRight
                    />
                    <SortableColumnHeader
                      label="Tickets 30d"
                      sortKey="tickets"
                      sort={sort}
                      onSort={handleSort}
                      alignRight
                    />
                    <th className={cn(TABLE_HEAD_CELL_CLASS, "text-right")}>14d queue</th>
                    <SortableColumnHeader
                      label="Records"
                      sortKey="records"
                      sort={sort}
                      onSort={handleSort}
                      alignRight
                    />
                  </tr>
                </thead>
                <tbody className={TABLE_BODY_DIVIDER_CLASS}>
                  {sortedManagers.map((lm) => {
                    const slaRow = slaPhase === "ready" ? slaById.get(lm.id) : undefined;
                    const ticketRow = ticketsPhase === "ready" ? ticketsById.get(lm.id) : undefined;
                    const health = slaRow ? decisionHealth(slaRow) : null;
                    return (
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
                              <p className="text-muted-foreground truncate text-xs">
                                {lm.open_idle_count} idle · {lm.unaddressed_absence_count} absences
                                · {lm.active_pip_count} active PIPs
                                {lm.awaiting_pip_count > 0 &&
                                  ` · ${lm.awaiting_pip_count} awaiting`}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className={TABLE_BODY_CELL_CLASS}>
                          {slaPhase === "loading" ? (
                            <MetricLoading />
                          ) : slaPhase === "error" ? (
                            <MetricUnavailable
                              onRetry={() => void slaQuery.refetch()}
                              fetching={slaQuery.isFetching}
                            />
                          ) : health ? (
                            <div>
                              <div className="flex items-center gap-1.5 whitespace-nowrap">
                                <span
                                  className={cn(
                                    "font-mono font-semibold tabular-nums",
                                    toneTextClass[health.tone]
                                  )}
                                >
                                  {health.pct}%
                                </span>
                                <span
                                  className={cn("text-xs font-medium", toneTextClass[health.tone])}
                                >
                                  {health.word}
                                </span>
                              </div>
                              {health.typeSubtext && (
                                <div className="text-muted-foreground font-mono text-xs whitespace-nowrap tabular-nums">
                                  {health.typeSubtext}
                                </div>
                              )}
                            </div>
                          ) : slaRow ? (
                            <span className="text-muted-foreground text-xs">No decisions</span>
                          ) : (
                            <MetricDash />
                          )}
                        </td>
                        <td
                          className={cn(TABLE_BODY_CELL_CLASS, "text-right font-mono tabular-nums")}
                        >
                          {slaPhase === "loading" ? (
                            <MetricLoading />
                          ) : slaPhase === "error" ? (
                            <MetricUnavailable
                              onRetry={() => void slaQuery.refetch()}
                              fetching={slaQuery.isFetching}
                            />
                          ) : slaRow ? (
                            <div>
                              <span
                                className={cn(
                                  "font-semibold",
                                  slaRow.overdue_now > 0 ? toneTextClass.danger : "text-foreground"
                                )}
                              >
                                {slaRow.waiting}
                              </span>
                              {slaRow.oldest_waiting_days != null && (
                                <div className="text-muted-foreground text-xs">
                                  oldest {slaRow.oldest_waiting_days}d
                                </div>
                              )}
                            </div>
                          ) : (
                            <MetricDash />
                          )}
                        </td>
                        <td
                          className={cn(TABLE_BODY_CELL_CLASS, "text-right font-mono tabular-nums")}
                        >
                          {slaPhase === "loading" ? (
                            <MetricLoading />
                          ) : slaPhase === "error" ? (
                            <MetricUnavailable
                              onRetry={() => void slaQuery.refetch()}
                              fetching={slaQuery.isFetching}
                            />
                          ) : slaRow ? (
                            <div>
                              <span
                                className={cn(
                                  "font-semibold",
                                  slaRow.breaches > 0 ? toneTextClass.danger : "text-foreground"
                                )}
                              >
                                {slaRow.breaches}
                              </span>
                              {slaRow.overdue_now > 0 && (
                                <div className="text-muted-foreground text-xs">
                                  {slaRow.overdue_now} overdue now
                                </div>
                              )}
                            </div>
                          ) : (
                            <MetricDash />
                          )}
                        </td>
                        <td
                          className={cn(
                            TABLE_BODY_CELL_CLASS,
                            "text-right font-mono text-xs tabular-nums"
                          )}
                        >
                          {ticketsPhase === "loading" ? (
                            <MetricLoading />
                          ) : ticketsPhase === "error" ? (
                            <MetricUnavailable
                              onRetry={() => void ticketsQuery.refetch()}
                              fetching={ticketsQuery.isFetching}
                            />
                          ) : ticketRow && ticketRow.resolved != null ? (
                            <div>
                              <span className="text-foreground font-medium">
                                {ticketRow.resolved}
                              </span>
                              <TicketNotes row={ticketRow} />
                            </div>
                          ) : ticketRow ? (
                            <span className="text-muted-foreground">No upload</span>
                          ) : (
                            <MetricDash />
                          )}
                        </td>
                        <td className={cn(TABLE_BODY_CELL_CLASS, "text-right")}>
                          <TrendCell points={trendById.get(lm.id) ?? []} />
                        </td>
                        <td className={cn(TABLE_BODY_CELL_CLASS, TABLE_ACTIONS_CELL_CLASS)}>
                          <div className="flex items-center justify-end gap-2">
                            <span className="font-mono tabular-nums">{lm.record_count}</span>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => onViewRecords(lm.id)}
                            >
                              View records
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="divide-border/50 divide-y md:hidden">
              {sortedManagers.map((lm) => {
                const slaRow = slaPhase === "ready" ? slaById.get(lm.id) : undefined;
                const ticketRow = ticketsPhase === "ready" ? ticketsById.get(lm.id) : undefined;
                const health = slaRow ? decisionHealth(slaRow) : null;
                return (
                  <div key={lm.id} className="space-y-2 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          aria-hidden="true"
                          className="bg-muted text-foreground flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                        >
                          {getInitials(lm.name)}
                        </span>
                        <div className="min-w-0">
                          <Link
                            to={`/pm/line-managers/${lm.id}`}
                            className="text-foreground block truncate text-sm font-medium hover:underline"
                          >
                            {lm.name}
                          </Link>
                          <p className="text-muted-foreground truncate text-xs">
                            {lm.team_name ?? "No team assigned"} · {lm.team_size} members
                          </p>
                        </div>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => onViewRecords(lm.id)}
                      >
                        {lm.record_count} records
                      </Button>
                    </div>
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
                      <div>
                        <dt className="text-muted-foreground text-xs">Decision health</dt>
                        <dd className="mt-0.5 text-sm">
                          {slaPhase === "loading" ? (
                            <MetricLoading />
                          ) : slaPhase === "error" ? (
                            <MetricUnavailable
                              onRetry={() => void slaQuery.refetch()}
                              fetching={slaQuery.isFetching}
                            />
                          ) : health ? (
                            <span
                              className={cn(
                                "font-mono font-semibold tabular-nums",
                                toneTextClass[health.tone]
                              )}
                            >
                              {health.pct}% · {health.word}
                            </span>
                          ) : slaRow ? (
                            <span className="text-muted-foreground">No decisions</span>
                          ) : (
                            <MetricDash />
                          )}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground text-xs">Waiting on them</dt>
                        <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                          {slaPhase === "loading" ? (
                            <MetricLoading />
                          ) : slaPhase === "error" ? (
                            <MetricUnavailable
                              onRetry={() => void slaQuery.refetch()}
                              fetching={slaQuery.isFetching}
                            />
                          ) : slaRow ? (
                            `${slaRow.waiting} pending${slaRow.oldest_waiting_days != null ? ` · oldest ${slaRow.oldest_waiting_days}d` : ""}`
                          ) : (
                            <MetricDash />
                          )}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground text-xs">Breaches</dt>
                        <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                          {slaPhase === "loading" ? (
                            <MetricLoading />
                          ) : slaPhase === "error" ? (
                            <MetricUnavailable
                              onRetry={() => void slaQuery.refetch()}
                              fetching={slaQuery.isFetching}
                            />
                          ) : slaRow ? (
                            <span
                              className={slaRow.breaches > 0 ? toneTextClass.danger : undefined}
                            >
                              {slaRow.breaches}
                            </span>
                          ) : (
                            <MetricDash />
                          )}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground text-xs">Tickets 30d</dt>
                        <dd className="mt-0.5 font-mono text-sm tabular-nums">
                          {ticketsPhase === "loading" ? (
                            <MetricLoading />
                          ) : ticketsPhase === "error" ? (
                            <MetricUnavailable
                              onRetry={() => void ticketsQuery.refetch()}
                              fetching={ticketsQuery.isFetching}
                            />
                          ) : ticketRow && ticketRow.resolved != null ? (
                            <>
                              {ticketRow.resolved}
                              <TicketNotes row={ticketRow} />
                            </>
                          ) : ticketRow ? (
                            "No upload"
                          ) : (
                            <MetricDash />
                          )}
                        </dd>
                      </div>
                    </dl>
                    <div className="border-border/50 flex items-center justify-between gap-2 border-t pt-2">
                      <span className="text-muted-foreground text-xs">14d queue</span>
                      <TrendCell points={trendById.get(lm.id) ?? []} />
                      <span className="text-muted-foreground font-mono text-xs tabular-nums">
                        {lm.open_idle_count} idle · {lm.unaddressed_absence_count} absences ·{" "}
                        {lm.active_pip_count} active PIPs
                        {lm.awaiting_pip_count > 0 && ` · ${lm.awaiting_pip_count} awaiting`}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>
    </div>
  );
}

import React, { useMemo } from "react";
import { FileSpreadsheet, Plus } from "lucide-react";
import { endOfMonth } from "date-fns";
import { SearchField } from "@/components/ui/SearchField";
import { FilterToolbar } from "@/components/ui/FilterToolbar";
import { Chip } from "@/components/ui/Chip";
import { useSearchParams } from "react-router-dom";
import { useQueries } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { downloadBlobResponse } from "@/lib/download";
import { GlassCard } from "@/components/ui/GlassCard";
import { DateRangePicker } from "@/components/ui/DateRangePicker";
import { Label } from "@/components/ui/label";
import { toLocalISODate } from "@/lib/date-format-utils";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toneTextClass } from "@/components/ui/tone";
import { usePermissions } from "@/context/PermissionContext";
import { useAuth } from "@/hooks/useAuth";
import {
  KIND_ICONS,
  RECORD_CONFIGS,
  parseKind,
  type RecordKind,
  type RecordRow,
} from "./recordKinds";
import { useRecordActions } from "./useRecordActions";
import { RecordListPanel } from "./RecordListPanel";
import { RecordStrip } from "./RecordStrip";
import { recordsToCsv } from "./recordsCsv";
import {
  ProgressRing,
  SCORECARD_CARD_CLASS,
  SCORECARD_TINTED_HEADER_CLASS,
} from "../scorecard/primitives";
import { cn } from "@/lib/utils";

const RECORDS_PAGE_SIZE = 8;

type StateFilter = "all" | "attention" | "done";

/** Toolbar verb per record kind for the create entry point. */
const CREATE_LABELS: Record<RecordKind, string> = {
  meetings: "Log meeting",
  idle: "Flag idle",
  absences: "Flag absence",
  reviews: "Log monthly management review",
  promotions: "Nominate",
  pips: "Open PIP",
};

const parseStateFilter = (raw: string | null): StateFilter =>
  raw === "attention" || raw === "done" ? raw : "all";

const toneForState = (tone: string): boolean => tone === "warning" || tone === "danger";

/**
 * TL records workspace: filter toolbar, category sidebar and the record table,
 * following the reference mockup on theme tokens. Every number derives from
 * already-loaded rows — the mockup's durations, sync rates and targets have no
 * backend and are deliberately not shown.
 */
export const RecordsTab: React.FC<{ onCreateRecord?: (kind: RecordKind) => void }> = ({
  onCreateRecord,
}) => {
  const [params, setParams] = useSearchParams();
  const { user } = useAuth();
  const { isAdmin, isSuperuser } = usePermissions();
  const kind = parseKind(params.get("kind"));
  const dateFrom = params.get("from") ?? "";
  const dateTo = params.get("to") ?? "";
  const month = params.get("month") ?? "";
  const search = (params.get("q") ?? "").trim().toLowerCase();
  const stateFilter = parseStateFilter(params.get("state"));
  const page = Math.max(1, Number(params.get("page") ?? 1) || 1);

  const resolvedFrom = dateFrom || (month ? `${month.slice(0, 7)}-01` : "");
  const resolvedTo =
    dateTo ||
    (month ? toLocalISODate(endOfMonth(new Date(`${month.slice(0, 7)}-01T00:00:00`))) : "");

  const setParam = (key: string, value: string | null, keepPage = false) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(key, value);
        else next.delete(key);
        if (!keepPage) next.delete("page");
        return next;
      },
      { replace: true }
    );

  const results = useQueries({
    queries: RECORD_CONFIGS.map((config) => ({
      queryKey: ["tl-scorecard", "records", config.key],
      queryFn: config.fetch,
    })),
  });

  const viewer = useMemo(() => {
    const staff = isAdmin || isSuperuser;
    return { userId: user?.id ?? null, isStaff: staff, canReview: staff };
  }, [user?.id, isAdmin, isSuperuser]);

  const inRange = (index: number, row: RecordRow): boolean => {
    // Compare calendar days only: a timestamp must not fall off the end date.
    const rowDate = (RECORD_CONFIGS[index].date(row) ?? "").slice(0, 10);
    if (!resolvedFrom && !resolvedTo) return true;
    if (!rowDate) return false;
    if (resolvedFrom && rowDate < resolvedFrom) return false;
    if (resolvedTo && rowDate > resolvedTo) return false;
    return true;
  };

  const matchesSearch = (index: number, row: RecordRow): boolean => {
    if (!search) return true;
    const config = RECORD_CONFIGS[index];
    const haystack = [
      config.title(row),
      config.state(row).label,
      config.person(row),
      config.typeChip(row),
      config.focus(row),
    ]
      .filter((cell): cell is string => typeof cell === "string")
      .join(" ")
      .toLowerCase();
    return haystack.includes(search);
  };

  /** Range + search only: stable counts for badges and pills. */
  const baseRows = (index: number): RecordRow[] | undefined =>
    results[index].data?.filter((row) => inRange(index, row) && matchesSearch(index, row));

  const inState = (index: number, row: RecordRow): boolean => {
    if (stateFilter === "all") return true;
    const tone = RECORD_CONFIGS[index].state(row).tone;
    return stateFilter === "attention" ? toneForState(tone) : tone === "success";
  };

  const activeIndex = RECORD_CONFIGS.findIndex((config) => config.key === kind);
  const activeRows = useMemo(() => {
    const base = baseRows(activeIndex);
    return base?.filter((row) => inState(activeIndex, row));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [results, activeIndex, resolvedFrom, resolvedTo, search, stateFilter]);
  const totalCount = results[activeIndex].data?.length ?? 0;
  const rangeCount = baseRows(activeIndex)?.length ?? 0;

  const attentionCount = useMemo(
    () =>
      (baseRows(activeIndex) ?? []).filter((row) =>
        toneForState(RECORD_CONFIGS[activeIndex].state(row).tone)
      ).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [results, activeIndex, resolvedFrom, resolvedTo, search]
  );

  const summary = useMemo(() => {
    let done = 0;
    let total = 0;
    results.forEach((result, index) => {
      for (const row of result.data ?? []) {
        if (!inRange(index, row)) continue;
        total += 1;
        if (RECORD_CONFIGS[index].state(row).tone === "success") done += 1;
      }
    });
    return { done, total, pct: total === 0 ? 0 : Math.round((done / total) * 100) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [results, resolvedFrom, resolvedTo]);

  const totalPages = Math.max(1, Math.ceil((activeRows?.length ?? 0) / RECORDS_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = activeRows?.slice(
    (safePage - 1) * RECORDS_PAGE_SIZE,
    safePage * RECORDS_PAGE_SIZE
  );

  const latest = useMemo(() => {
    let best: RecordRow | null = null;
    for (const row of activeRows ?? []) {
      if (RECORD_CONFIGS[activeIndex].focus(row) === null) continue;
      if (!best || RECORD_CONFIGS[activeIndex].date(row) > RECORD_CONFIGS[activeIndex].date(best)) {
        best = row;
      }
    }
    if (!best) return null;
    const focus = RECORD_CONFIGS[activeIndex].focus(best);
    if (!focus) return null;
    return {
      row: best,
      snippet: { person: RECORD_CONFIGS[activeIndex].person(best), focus },
    };
  }, [activeRows, activeIndex]);

  const { run, view, dialogs } = useRecordActions(viewer);

  const pills: { value: StateFilter; label: string }[] = [
    { value: "all", label: "All" },
    {
      value: "attention",
      label: attentionCount > 0 ? `Needs attention (${attentionCount})` : "Needs attention",
    },
    { value: "done", label: "Completed" },
  ];

  return (
    <div className="space-y-6">
      {/* Filter toolbar */}
      <GlassCard animateOnMount={false} className="p-4">
        <div className="flex flex-col gap-3">
          <FilterToolbar>
            <FilterToolbar.Search>
              <SearchField
                id="records-search"
                controlSize="sm"
                slashFocus
                aria-label="Search records or members"
                placeholder="Search records or members…"
                value={params.get("q") ?? ""}
                onChange={(v) => setParam("q", v || null)}
              />
            </FilterToolbar.Search>
            <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
              <Button
                variant="outline"
                size="control"
                className="shrink-0"
                aria-label="Export visible records (CSV)"
                title="Export visible records (CSV)"
                onClick={() => {
                  const stamp = new Date().toISOString().slice(0, 10).replaceAll("-", "");
                  downloadBlobResponse(
                    new Blob([recordsToCsv(RECORD_CONFIGS[activeIndex], activeRows ?? [])], {
                      type: "text/csv",
                    }),
                    `tl-${kind}-records-${stamp}.csv`
                  );
                }}
              >
                <FileSpreadsheet className="mr-1.5 h-4 w-4" aria-hidden="true" />
                Export CSV
              </Button>
              {onCreateRecord && (
                <Button size="control" onClick={() => onCreateRecord(kind)} className="shrink-0">
                  <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
                  {CREATE_LABELS[kind]}
                </Button>
              )}
            </div>
          </FilterToolbar>

          <FilterToolbar className="border-border/60 gap-3 border-t pt-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <Label
                htmlFor="records-date-range"
                className="text-muted-foreground text-xs font-semibold tracking-wider uppercase"
              >
                Timeframe
              </Label>
              <DateRangePicker
                id="records-date-range"
                controlSize="sm"
                from={resolvedFrom}
                to={resolvedTo}
                onChange={({ from: nextFrom, to: nextTo }) => {
                  setParams(
                    (prev) => {
                      const next = new URLSearchParams(prev);
                      if (nextFrom) next.set("from", nextFrom);
                      else next.delete("from");
                      if (nextTo) next.set("to", nextTo);
                      else next.delete("to");
                      next.delete("month");
                      next.delete("page");
                      return next;
                    },
                    { replace: true }
                  );
                }}
                placeholder="Filter by date"
                ariaLabel="Filter records by date"
                className="w-auto min-w-[220px]"
              />
              {(dateFrom || dateTo || month) && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setParams(
                      (prev) => {
                        const next = new URLSearchParams(prev);
                        next.delete("from");
                        next.delete("to");
                        next.delete("month");
                        next.delete("page");
                        return next;
                      },
                      { replace: true }
                    );
                  }}
                >
                  Clear
                </Button>
              )}
            </div>
            <FilterToolbar.Group
              className="flex-wrap gap-1.5"
              role="group"
              aria-label="State filter"
            >
              {pills.map((pill) => (
                <Chip
                  key={pill.value}
                  pressed={stateFilter === pill.value}
                  onClick={() => setParam("state", pill.value === "all" ? null : pill.value)}
                >
                  {pill.label}
                </Chip>
              ))}
            </FilterToolbar.Group>
          </FilterToolbar>
        </div>
      </GlassCard>

      {/* Master-detail */}
      <Tabs value={kind} onValueChange={(value) => setParam("kind", value as RecordKind)}>
        <div className="grid items-start gap-6 lg:grid-cols-12">
          <div className="lg:col-span-3">
            <div className="lg:hidden">
              <Label htmlFor="records-kind">Record type</Label>
              <Select value={kind} onValueChange={(value) => setParam("kind", value as RecordKind)}>
                <SelectTrigger id="records-kind" className="mt-1.5 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {RECORD_CONFIGS.map((config) => (
                    <SelectItem key={config.key} value={config.key}>
                      {config.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className={cn(SCORECARD_CARD_CLASS, "hidden overflow-hidden lg:block")}>
              <div
                className={cn(SCORECARD_TINTED_HEADER_CLASS, "flex items-center justify-between")}
              >
                <p className="text-foreground text-xs font-semibold tracking-wide uppercase">
                  Record Categories
                </p>
                <div
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={summary.pct}
                  aria-label="Resolved records"
                >
                  <ProgressRing
                    percent={summary.pct}
                    size={34}
                    strokeWidth={3.5}
                    tone="success"
                    label={`${summary.pct}%`}
                    ariaLabel="Resolved records"
                  />
                </div>
              </div>
              <div className="p-2.5">
                <TabsList
                  aria-label="Record categories"
                  className="flex h-auto flex-col items-stretch gap-1 bg-transparent p-0"
                >
                  {RECORD_CONFIGS.map((config, index) => {
                    const Icon = KIND_ICONS[config.key].icon;
                    const tone = KIND_ICONS[config.key].tone;
                    const count = baseRows(index)?.length ?? 0;
                    return (
                      <TabsTrigger
                        key={config.key}
                        value={config.key}
                        className="group data-[state=active]:bg-foreground data-[state=active]:text-background data-[state=inactive]:text-muted-foreground data-[state=inactive]:hover:bg-muted/60 data-[state=inactive]:hover:text-foreground flex min-h-10 w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs data-[state=active]:font-semibold data-[state=active]:shadow-sm"
                      >
                        <Icon
                          className={`h-4 w-4 shrink-0 ${toneTextClass[tone]}`}
                          aria-hidden="true"
                        />
                        <span className="truncate">{config.label}</span>
                        <span className="bg-muted text-muted-foreground group-data-[state=active]:bg-background/20 group-data-[state=active]:text-background ml-auto rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums">
                          {count}
                        </span>
                      </TabsTrigger>
                    );
                  })}
                </TabsList>
                <div className="border-line-subtle mt-3 border-t px-2 pt-3">
                  <div className="text-muted-foreground flex items-center justify-between text-xs">
                    <span>Resolved</span>
                    <span className="text-foreground font-semibold tabular-nums">
                      {summary.pct}%
                    </span>
                  </div>
                  <p className="text-muted-foreground mt-1 text-xs">
                    Share of completed records across all categories.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="min-w-0 space-y-4 lg:col-span-9">
            {RECORD_CONFIGS.map((config, index) => (
              <TabsContent key={config.key} value={config.key} className="mt-0 min-w-0">
                {index === activeIndex && (
                  <div className="space-y-4">
                    {activeRows && (
                      <RecordStrip
                        config={config}
                        rows={activeRows}
                        totalTrend={
                          dateFrom || dateTo || month || stateFilter !== "all"
                            ? `of ${rangeCount} total`
                            : "across all records"
                        }
                      />
                    )}
                    <RecordListPanel
                      config={config}
                      rows={pageRows ?? []}
                      total={activeRows?.length ?? 0}
                      page={safePage}
                      pageSize={RECORDS_PAGE_SIZE}
                      onPageChange={(next) => setParam("page", String(next), true)}
                      latest={latest}
                      historyHref={`?tab=records&kind=${kind}`}
                      totalCount={totalCount}
                      isLoading={results[index].isLoading}
                      error={results[index].error}
                      onRetry={() => results[index].refetch()}
                      viewer={viewer}
                      onAction={(action, record) => run(action, config, record)}
                      onView={(record) => view(config, record)}
                    />
                  </div>
                )}
              </TabsContent>
            ))}
          </div>
        </div>
      </Tabs>
      {dialogs}
    </div>
  );
};

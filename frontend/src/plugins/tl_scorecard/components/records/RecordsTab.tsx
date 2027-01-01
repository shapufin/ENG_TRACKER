import React, { useMemo } from "react";
import { FileSpreadsheet, Plus, X } from "lucide-react";
import { endOfMonth } from "date-fns";
import { SearchField } from "@/components/ui/SearchField";
import { FilterToolbar } from "@/components/ui/FilterToolbar";
import { Chip } from "@/components/ui/Chip";
import { useSearchParams } from "react-router-dom";
import { useQueries } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { currentBusinessDateISO } from "@/lib/date-format-utils";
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
const ALL = "all";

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
export const RecordsTab: React.FC<{
  onCreateRecord?: (kind: RecordKind) => void;
  /** The Ops/GM review is no longer recorded; past ones stay listed. */
  reviewsRetired?: boolean;
}> = ({ onCreateRecord, reviewsRetired }) => {
  const [params, setParams] = useSearchParams();
  const { user } = useAuth();
  const { isAdmin, isSuperuser } = usePermissions();
  const kind = parseKind(params.get("kind"));
  const dateFrom = params.get("from") ?? "";
  const dateTo = params.get("to") ?? "";
  const month = params.get("month") ?? "";
  const search = (params.get("q") ?? "").trim().toLowerCase();
  // Exact user id: an unknown or malformed one matches no record.
  const member = params.get("member");
  const stateFilter = parseStateFilter(params.get("state"));
  const type = params.get("type");
  const requestedPage = Number(params.get("page"));
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;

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

  // A type belongs to one category, so it goes when another is opened.
  const openKind = (value: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set("kind", value);
        next.delete("type");
        next.delete("page");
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

  const isMember = (index: number, row: RecordRow): boolean =>
    member === null || String(RECORD_CONFIGS[index].memberId(row)) === member;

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

  const isType = (index: number, row: RecordRow): boolean => {
    const types = RECORD_CONFIGS[index].types;
    return !type || !types || types.of(row) === type;
  };

  /** Range, type, person and search: stable counts for badges and pills. */
  const baseRows = (index: number): RecordRow[] | undefined =>
    results[index].data?.filter(
      (row) =>
        inRange(index, row) &&
        isType(index, row) &&
        isMember(index, row) &&
        matchesSearch(index, row)
    );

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
  }, [results, activeIndex, resolvedFrom, resolvedTo, type, member, search, stateFilter]);
  const totalCount = results[activeIndex].data?.length ?? 0;
  const rangeCount = baseRows(activeIndex)?.length ?? 0;

  const attentionCount = useMemo(
    () =>
      (baseRows(activeIndex) ?? []).filter((row) =>
        toneForState(RECORD_CONFIGS[activeIndex].state(row).tone)
      ).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [results, activeIndex, resolvedFrom, resolvedTo, type, member, search]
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

  const memberName = () => {
    for (const [index, config] of RECORD_CONFIGS.entries()) {
      const row = results[index].data?.find((item) => isMember(index, item));
      if (row) return config.person(row);
    }
    return "unknown";
  };

  const activeConfig = RECORD_CONFIGS[activeIndex];
  const stateLabels = activeConfig.stateLabels ?? {
    attention: "Needs attention",
    done: "Completed",
  };
  const people = [
    ...new Map(
      (results[activeIndex].data ?? []).flatMap((row) => {
        const id = activeConfig.memberId(row);
        return id === null ? [] : [[id, activeConfig.person(row)] as const];
      })
    ),
  ].sort(([, a], [, b]) => a.localeCompare(b));

  const pills: { value: StateFilter; label: string }[] = [
    { value: "all", label: "All" },
    {
      value: "attention",
      label:
        attentionCount > 0 ? `${stateLabels.attention} (${attentionCount})` : stateLabels.attention,
    },
    { value: "done", label: stateLabels.done },
  ];

  const filterToolbarCard = (
    <GlassCard animateOnMount={false} className="p-3.5">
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
              size="control-sm"
              className="shrink-0"
              aria-label="Export visible records (CSV)"
              title="Export visible records (CSV)"
              onClick={() => {
                const stamp = currentBusinessDateISO().replaceAll("-", "");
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
            {onCreateRecord && !(reviewsRetired && kind === "reviews") && (
              <Button size="control-sm" onClick={() => onCreateRecord(kind)} className="shrink-0">
                <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
                {CREATE_LABELS[kind]}
              </Button>
            )}
          </div>
        </FilterToolbar>

        <FilterToolbar className="border-border gap-3 border-t pt-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <Label htmlFor="records-date-range" className="text-muted-foreground font-semibold">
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
                size="control-sm"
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
          {activeConfig.types && (
            <Select
              value={type ?? ALL}
              onValueChange={(value) => setParam("type", value === ALL ? null : value)}
            >
              <SelectTrigger
                controlSize="sm"
                className="w-full sm:w-auto"
                aria-label={activeConfig.types.label}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All meeting types</SelectItem>
                {activeConfig.types.options.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {member === null && people.length > 0 && (
            <Select
              value={ALL}
              onValueChange={(value) => setParam("member", value === ALL ? null : value)}
            >
              <SelectTrigger controlSize="sm" className="w-full sm:w-auto" aria-label="Person">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Everyone</SelectItem>
                {people.map(([id, label]) => (
                  <SelectItem key={id} value={String(id)}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <FilterToolbar.Group className="flex-wrap gap-1.5" role="group" aria-label="State filter">
            {member !== null && (
              <Chip
                pressed
                aria-label={`Remove member filter: ${memberName()}`}
                onClick={() => setParam("member", null)}
              >
                {memberName()}
                <X className="h-3 w-3" aria-hidden="true" />
              </Chip>
            )}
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
  );

  return (
    <div className="space-y-6">
      {/* Master-detail */}
      <Tabs value={kind} onValueChange={openKind}>
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[216px_minmax(0,1fr)]">
          <div>
            <div className="lg:hidden">
              <Label htmlFor="records-kind">Record type</Label>
              <Select value={kind} onValueChange={openKind}>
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
            <div
              className={cn(
                SCORECARD_CARD_CLASS,
                "hidden overflow-hidden lg:sticky lg:top-4 lg:block"
              )}
            >
              <div className={cn(SCORECARD_TINTED_HEADER_CLASS, "px-3.5 py-2.5")}>
                <p className="text-foreground text-xs font-semibold">Record Categories</p>
              </div>
              <div className="p-2">
                <TabsList
                  aria-label="Record categories"
                  className="flex h-auto flex-col items-stretch gap-0.5 bg-transparent p-0"
                >
                  {RECORD_CONFIGS.map((config, index) => {
                    const Icon = KIND_ICONS[config.key].icon;
                    const tone = KIND_ICONS[config.key].tone;
                    const count = baseRows(index)?.length ?? 0;
                    return (
                      <TabsTrigger
                        key={config.key}
                        value={config.key}
                        className="group data-[state=active]:bg-foreground data-[state=active]:text-background data-[state=inactive]:text-muted-foreground data-[state=inactive]:hover:bg-muted/60 data-[state=inactive]:hover:text-foreground flex min-h-9 w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs data-[state=active]:font-semibold"
                      >
                        <Icon
                          className={`h-3.5 w-3.5 shrink-0 ${toneTextClass[tone]}`}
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
              </div>
              <div className="border-border bg-muted/50 flex items-center justify-between gap-2.5 border-t px-3.5 py-3">
                <div className="min-w-0">
                  <div className="text-foreground text-xs font-semibold">Resolved rate</div>
                  <p className="text-muted-foreground mt-0.5 text-xs">
                    All {RECORD_CONFIGS.length} categories
                  </p>
                </div>
                <div
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={summary.pct}
                  aria-label="Resolved records"
                  className="shrink-0"
                >
                  <ProgressRing
                    percent={summary.pct}
                    size={40}
                    strokeWidth={4}
                    tone="success"
                    label={`${summary.pct}%`}
                    ariaLabel="Resolved records"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="min-w-0 space-y-4">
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
                            : "in this category"
                        }
                      />
                    )}
                    {filterToolbarCard}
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

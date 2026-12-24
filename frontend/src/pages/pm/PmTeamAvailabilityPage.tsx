import React, { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQueries, useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Clock,
  Download,
  Info,
  RotateCcw,
  UserX,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchField } from "@/components/ui/SearchField";
import { SegmentedSwitch } from "@/components/ui/SegmentedSwitch";
import { StatusBadge } from "@/components/ui/StatusBadge";
import {
  TABLE_BODY_CELL_CLASS,
  TABLE_BODY_DIVIDER_CLASS,
  TABLE_HEAD_CELL_CLASS,
  TABLE_HEAD_ROW_CLASS,
  TABLE_ROW_HOVER_CLASS,
} from "@/components/ui/tableStyles";
import { currentBusinessDateISO } from "@/lib/date-format-utils";
import {
  AVAILABILITY_MAX_WINDOW_DAYS,
  availabilityBucketLabel,
  buildTeamAvailabilityCsv,
  classifyAvailabilityBucket,
  diffIsoDays,
  formatLeaveTypeLabel,
  formatShortDateRange,
  getAvailabilityPresetRange,
  getInitials,
  triggerCsvDownload,
  type AvailabilityBucket,
  type AvailabilityPreset,
} from "@/lib/pmLeaveUtils";
import { cn } from "@/lib/utils";
import {
  pmWorkspaceService,
  type PmLineManagerSummary,
  type PmWorkspaceLeaveRow,
} from "@/services/pmWorkspaceService";
import { PmWorkspaceHeader } from "./PmWorkspaceHeader";
import { PmEmployeeDrawer } from "./PmEmployeeDrawer";

type GroupingMode = "line_manager" | "client";
type StatusFilter = "all" | "away_now" | "approved_upcoming" | "pending_lm";

interface AvailabilityDisplayEntry {
  key: string;
  groupLabel: string;
  row: PmWorkspaceLeaveRow;
  bucket: AvailabilityBucket;
  bucketLabel: string;
}

const renderAvailabilityStatus = (bucket: AvailabilityBucket, row: PmWorkspaceLeaveRow) => {
  if (bucket === "away_now") {
    return (
      <span className="text-tone-warning-text inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap">
        <UserX className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        Away now
      </span>
    );
  }
  if (bucket === "approved_upcoming") {
    return (
      <span className="text-tone-success-text inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        Approved
      </span>
    );
  }
  if (bucket === "pending_lm") {
    return (
      <span className="text-tone-warning-text inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap">
        <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        {availabilityBucketLabel(row, bucket)}
      </span>
    );
  }
  return <StatusBadge variant="approved" label="Approved (past)" isCompact />;
};

export const PmTeamAvailabilityPage: React.FC = () => {
  const initialToday = currentBusinessDateISO();
  const initialRange = getAvailabilityPresetRange("next_14d", initialToday);

  const [preset, setPreset] = useState<AvailabilityPreset | null>("next_14d");
  const [dateFrom, setDateFrom] = useState(initialRange.from);
  const [dateTo, setDateTo] = useState(initialRange.to);
  const [grouping, setGrouping] = useState<GroupingMode>("line_manager");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [selectedClient, setSelectedClient] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  const rangeSpanDays = dateFrom && dateTo ? diffIsoDays(dateFrom, dateTo) + 1 : 0;
  const rangeError =
    !dateFrom || !dateTo
      ? "Select both From and To dates."
      : rangeSpanDays > AVAILABILITY_MAX_WINDOW_DAYS
        ? `Date range cannot exceed ${AVAILABILITY_MAX_WINDOW_DAYS} days.`
        : null;

  const lmQuery = useQuery({
    queryKey: ["pm", "workspace", "line-managers"],
    queryFn: () => pmWorkspaceService.getLineManagers(),
  });

  const leaveQuery = useQuery({
    queryKey: ["pm", "workspace", "leave", { from: dateFrom, to: dateTo }],
    queryFn: () => pmWorkspaceService.getLeaveWindow({ from: dateFrom, to: dateTo }),
    enabled: rangeError === null,
  });

  const rosterQueries = useQueries({
    queries: (lmQuery.data?.results ?? []).map((lm) => ({
      queryKey: ["pm", "workspace", "line-managers", lm.id, "team"],
      queryFn: () => pmWorkspaceService.getLineManagerTeam(lm.id),
      enabled: grouping === "client" || statusFilter === "all",
    })),
  });
  const rosterQueryByLm = useMemo(() => {
    const map = new Map<number, (typeof rosterQueries)[number]>();
    const lms = lmQuery.data?.results ?? [];
    lms.forEach((lm, idx) => {
      const q = rosterQueries[idx];
      if (q) map.set(lm.id, q);
    });
    return map;
  }, [lmQuery.data?.results, rosterQueries]);
  const rosterByLm = useMemo(() => {
    const map = new Map<number, import("@/services/pmWorkspaceService").PmTeamMember[]>();
    for (const q of rosterQueries) {
      if (q.data) map.set(q.data.line_manager_id, q.data.results);
    }
    return map;
  }, [rosterQueries]);

  const todayIso = leaveQuery.data?.business_today ?? lmQuery.data?.business_today ?? initialToday;
  const lineManagers = useMemo(() => lmQuery.data?.results ?? [], [lmQuery.data]);
  const lmById = useMemo(() => {
    const map = new Map<number, PmLineManagerSummary>();
    for (const lm of lineManagers) map.set(lm.id, lm);
    return map;
  }, [lineManagers]);

  const rawRows = useMemo(() => leaveQuery.data?.results ?? [], [leaveQuery.data]);

  const applyPreset = (next: AvailabilityPreset) => {
    const range = getAvailabilityPresetRange(next, todayIso);
    setPreset(next);
    setDateFrom(range.from);
    setDateTo(range.to);
  };

  const handleDateFromChange = (value: string) => {
    setPreset(null);
    setDateFrom(value);
    if (value && dateTo && dateTo < value) setDateTo(value);
  };

  const handleDateToChange = (value: string) => {
    setPreset(null);
    if (value && dateFrom && value < dateFrom) {
      setDateFrom(value);
      setDateTo(dateFrom);
      return;
    }
    setDateTo(value);
  };

  const handleReset = () => {
    const range = getAvailabilityPresetRange("next_14d", todayIso);
    setPreset("next_14d");
    setDateFrom(range.from);
    setDateTo(range.to);
    setGrouping("line_manager");
    setStatusFilter("all");
    setSelectedClient(null);
    setSearch("");
  };

  // Search-filtered rows drive status counts so counts stay consistent with the visible search.
  const searchedRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rawRows;
    return rawRows.filter((row) => {
      const lmNames = row.line_manager_ids.map((id) => lmById.get(id)?.name ?? "").join(" ");
      const haystack = [row.user_name, row.team_name ?? "", lmNames, ...row.clients]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [lmById, rawRows, search]);

  const statusCounts = useMemo(() => {
    let awayNow = 0;
    let approvedUpcoming = 0;
    let pendingLm = 0;
    for (const row of searchedRows) {
      const bucket = classifyAvailabilityBucket(row, todayIso);
      if (bucket === "away_now") awayNow += 1;
      else if (bucket === "approved_upcoming") approvedUpcoming += 1;
      else if (bucket === "pending_lm") pendingLm += 1;
    }
    return {
      all: searchedRows.length,
      away_now: awayNow,
      approved_upcoming: approvedUpcoming,
      pending_lm: pendingLm,
    };
  }, [searchedRows, todayIso]);

  const filteredRows = useMemo(() => {
    if (statusFilter === "all") return searchedRows;
    return searchedRows.filter((row) => classifyAvailabilityBucket(row, todayIso) === statusFilter);
  }, [searchedRows, statusFilter, todayIso]);

  // Build grouped views and one flat CSV list matching the displayed group rows 1:1.
  const lmGroups = useMemo(() => {
    const groups: Array<{ lm: PmLineManagerSummary; entries: AvailabilityDisplayEntry[] }> = [];
    for (const lm of lineManagers) {
      const seen = new Set<number>();
      const entries: AvailabilityDisplayEntry[] = [];
      for (const row of filteredRows) {
        if (!row.line_manager_ids.includes(lm.id)) continue;
        if (seen.has(row.id)) continue;
        seen.add(row.id);
        const bucket = classifyAvailabilityBucket(row, todayIso);
        entries.push({
          key: `lm-${lm.id}-req-${row.id}`,
          groupLabel: lm.name,
          row,
          bucket,
          bucketLabel: availabilityBucketLabel(row, bucket),
        });
      }
      groups.push({ lm, entries });
    }
    return groups;
  }, [filteredRows, lineManagers, todayIso]);

  // People, not requests: two requests by one person are one person away.
  const clientCounts = useMemo(() => {
    const onLeave = new Map<string, Set<number>>();
    for (const row of filteredRows) {
      for (const client of row.clients.length > 0 ? row.clients : ["Unassigned"]) {
        onLeave.set(client, (onLeave.get(client) ?? new Set()).add(row.user_id));
      }
    }
    // The total is shown only when every roster is loaded, never a partial one.
    const rostersReady = lineManagers.every((lm) => rosterByLm.has(lm.id));
    // Seeded with the people away, so a stale roster can never show "2 of 1".
    const assigned = new Map(Array.from(onLeave, ([client, ids]) => [client, new Set(ids)]));
    if (rostersReady) {
      const people = [...lineManagers, ...Array.from(rosterByLm.values()).flat()];
      for (const person of people) {
        for (const client of person.clients.length > 0 ? person.clients : ["Unassigned"]) {
          assigned.set(client, (assigned.get(client) ?? new Set()).add(person.id));
        }
      }
    }
    return Array.from(onLeave.entries())
      .map(([client, people]) => ({
        client,
        away: people.size,
        assigned: rostersReady ? (assigned.get(client)?.size ?? null) : null,
      }))
      .sort((x, y) => x.client.localeCompare(y.client));
  }, [filteredRows, lineManagers, rosterByLm]);
  const peopleWithLeave = useMemo(
    () => new Set(filteredRows.map((row) => row.user_id)).size,
    [filteredRows]
  );

  const clientEntries = useMemo(() => {
    const seen = new Set<string>();
    const entries: AvailabilityDisplayEntry[] = [];
    for (const row of filteredRows) {
      const uniqueClients =
        row.clients.length > 0 ? Array.from(new Set(row.clients)) : ["Unassigned"];
      if (selectedClient && !uniqueClients.includes(selectedClient)) continue;
      const dedupKey = `client-req-${row.id}`;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);
      const bucket = classifyAvailabilityBucket(row, todayIso);
      entries.push({
        key: dedupKey,
        groupLabel: selectedClient ?? "All clients",
        row,
        bucket,
        bucketLabel: availabilityBucketLabel(row, bucket),
      });
    }
    return entries;
  }, [filteredRows, selectedClient, todayIso]);

  const exportEntries = useMemo(
    () => (grouping === "line_manager" ? lmGroups.flatMap((g) => g.entries) : clientEntries),
    [clientEntries, grouping, lmGroups]
  );

  const handleExportCsv = () => {
    const csv = buildTeamAvailabilityCsv(exportEntries, {
      lineManagerNamesById: new Map(lineManagers.map((lm) => [lm.id, lm.name])),
      from: dateFrom,
      to: dateTo,
    });
    triggerCsvDownload(`team-availability-${dateFrom}-to-${dateTo}.csv`, csv);
  };

  // The drawer opens on the first visible month of the leave, not on today's.
  const leaveMonthOf = (row: PmWorkspaceLeaveRow) => {
    const visibleStart = row.start_date > dateFrom ? row.start_date : dateFrom;
    const [year, month] = visibleStart.split("-").map(Number);
    return { year, month: month - 1 };
  };

  const renderPerson = (row: PmWorkspaceLeaveRow) => {
    if (row.is_line_manager && lmById.has(row.user_id)) {
      return (
        <Link
          to={`/pm/line-managers/${row.user_id}`}
          state={{ from: "availability" }}
          className="text-foreground hover:text-primary font-medium hover:underline"
        >
          {row.user_name}
        </Link>
      );
    }
    const managerId = row.line_manager_ids.find((id) => lmById.has(id));
    if (row.is_line_manager || managerId === undefined)
      return <span className="font-medium">{row.user_name}</span>;
    return (
      <PmEmployeeDrawer
        lookup={{ id: row.user_id, name: row.user_name, managerId }}
        today={todayIso}
        initialTab="leave"
        initialLeaveMonth={leaveMonthOf(row)}
      />
    );
  };

  const renderClientBadges = (clients: string[]) =>
    clients.length === 0 ? (
      <span className="text-muted-foreground text-xs">Unassigned</span>
    ) : (
      <div className="flex flex-wrap gap-1">
        {clients.map((client) => (
          <Badge key={client} variant="outline" className="text-xs font-normal">
            {client}
          </Badge>
        ))}
      </div>
    );

  const isLoading = lmQuery.isLoading || (rangeError === null && leaveQuery.isLoading);
  const hasError = lmQuery.isError || leaveQuery.isError;
  const needsRosters = grouping === "line_manager" && statusFilter === "all";
  const rosterLoading =
    needsRosters && rosterQueries.some((query) => query.isLoading && !query.data);

  return (
    <div className="space-y-5">
      <PmWorkspaceHeader
        activeView="team-availability"
        title="Team availability"
        subtitle="Recorded leave across teams reporting to your paired Line Managers."
      />

      <section
        aria-label="Team availability filters"
        className="border-border bg-card space-y-3 rounded-xl border p-4 shadow-xs"
      >
        <div className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
          <div className="flex flex-wrap items-end gap-2">
            <SegmentedSwitch
              ariaLabel="Date range presets"
              tone="ink"
              value={preset}
              onChange={applyPreset}
              options={[
                { value: "today", label: "Today" },
                { value: "next_14d", label: "Next 14 days" },
                { value: "this_month", label: "This month" },
              ]}
            />
            <div className="flex items-end gap-2">
              <div className="space-y-1">
                <Label htmlFor="pm-avail-from" className="text-muted-foreground text-xs">
                  From
                </Label>
                <Input
                  id="pm-avail-from"
                  type="date"
                  value={dateFrom}
                  onChange={(e) => handleDateFromChange(e.target.value)}
                  className="w-36 font-mono text-xs tabular-nums"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="pm-avail-to" className="text-muted-foreground text-xs">
                  To
                </Label>
                <Input
                  id="pm-avail-to"
                  type="date"
                  value={dateTo}
                  onChange={(e) => handleDateToChange(e.target.value)}
                  className="w-36 font-mono text-xs tabular-nums"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <SegmentedSwitch
              ariaLabel="Group availability by"
              tone="ink"
              value={grouping}
              onChange={(next) => {
                setGrouping(next);
                if (next === "line_manager") setSelectedClient(null);
              }}
              options={[
                { value: "line_manager", label: "By Line Manager" },
                { value: "client", label: "By Client" },
              ]}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={exportEntries.length === 0 || isLoading || hasError || rangeError !== null}
              onClick={handleExportCsv}
            >
              <Download className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              Export CSV ({exportEntries.length})
            </Button>
          </div>
        </div>

        <div className="border-border/60 flex flex-col gap-2 border-t pt-3 lg:flex-row lg:items-center lg:justify-between">
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label="Status filter"
          >
            {(
              [
                { id: "all", label: `All (${statusCounts.all})` },
                { id: "away_now", label: `Away now (${statusCounts.away_now})` },
                {
                  id: "approved_upcoming",
                  label: `Approved upcoming (${statusCounts.approved_upcoming})`,
                },
                { id: "pending_lm", label: `Pending (${statusCounts.pending_lm})` },
              ] as Array<{ id: StatusFilter; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                aria-pressed={statusFilter === tab.id}
                onClick={() => setStatusFilter(tab.id)}
                className={cn(
                  "focus-visible:ring-primary/40 rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:outline-none",
                  statusFilter === tab.id
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-card text-muted-foreground hover:text-foreground"
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <SearchField
              value={search}
              onChange={setSearch}
              placeholder="Search person, team, client..."
              aria-label="Search team availability"
              className="flex-1 sm:w-72 sm:flex-none"
            />
            <Button type="button" variant="ghost" size="sm" onClick={handleReset}>
              <RotateCcw className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
              Reset
            </Button>
          </div>
        </div>

        {rangeError && (
          <p role="alert" className="text-tone-danger-text text-xs font-medium">
            {rangeError}
          </p>
        )}
      </section>

      <div className="text-muted-foreground flex flex-wrap items-center justify-between gap-2 text-xs">
        <p className="inline-flex items-center gap-1.5">
          <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          Recorded leave only. Availability does not guarantee staffing coverage. Employee leave is
          decided by the Line Manager.
        </p>
        {dateFrom && dateTo && rangeError === null && (
          <span className="font-mono tabular-nums">
            {formatShortDateRange(dateFrom, dateTo)} (inclusive · Europe/Tirane)
          </span>
        )}
      </div>

      {rangeError ? null : hasError ? (
        <ErrorCard
          title="Could not load team availability"
          message="Leave data could not be retrieved. Errors are never shown as zero absences."
          onRetry={() => {
            void lmQuery.refetch();
            void leaveQuery.refetch();
          }}
        />
      ) : isLoading || rosterLoading ? (
        <div className="space-y-3" aria-busy="true" aria-label="Loading team availability">
          {[0, 1].map((idx) => (
            <div key={idx} className="bg-muted h-32 animate-pulse rounded-xl" />
          ))}
        </div>
      ) : grouping === "line_manager" ? (
        lmGroups.length === 0 ? (
          <div className="border-border bg-card rounded-xl border p-10 text-center text-sm">
            <p className="text-foreground font-medium">
              No Line Managers paired with your account.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {lmGroups.map(({ lm, entries }) => {
              const confirmedCount = entries.filter((e) => e.row.status === "approved").length;
              const pending = entries.filter((e) => e.row.status === "pending");
              const pendingOwnCount = pending.filter((e) => e.row.is_line_manager).length;
              const pendingCount = pending.length - pendingOwnCount;
              const leaveUserIds = new Set(entries.map((e) => e.row.user_id));
              const qLower = search.trim().toLowerCase();
              const workingMembers =
                statusFilter === "all"
                  ? (rosterByLm.get(lm.id) ?? []).filter((member) => {
                      if (leaveUserIds.has(member.id)) return false;
                      if (!qLower) return true;
                      return [member.name, member.team_name ?? "", lm.name, ...member.clients]
                        .join(" ")
                        .toLowerCase()
                        .includes(qLower);
                    })
                  : [];
              const lmRosterQuery = needsRosters ? rosterQueryByLm.get(lm.id) : undefined;
              const lmRosterError = Boolean(lmRosterQuery?.isError && !lmRosterQuery?.data);
              const hasAnyRow = entries.length > 0 || workingMembers.length > 0;
              return (
                <section
                  key={lm.id}
                  aria-label={`${lm.name} team availability`}
                  className="border-border bg-card overflow-hidden rounded-xl border shadow-xs"
                >
                  <div className="border-border/70 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 sm:px-5">
                    <div className="flex items-center gap-2.5">
                      <span
                        aria-hidden="true"
                        className="bg-foreground text-background flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                      >
                        {getInitials(lm.name)}
                      </span>
                      <div>
                        <p className="text-foreground text-sm font-semibold">
                          <Link
                            to={`/pm/line-managers/${lm.id}`}
                            state={{ from: "availability" }}
                            className="hover:underline"
                          >
                            {lm.name}
                          </Link>{" "}
                          {lm.team_name && (
                            <span className="text-muted-foreground font-normal">
                              · {lm.team_name}
                            </span>
                          )}
                        </p>
                        <p className="text-muted-foreground font-mono text-xs tabular-nums">
                          {lm.team_size} member{lm.team_size === 1 ? "" : "s"} · {confirmedCount}{" "}
                          confirmed · {pendingCount} pending LM
                          {pendingOwnCount > 0 && ` · ${pendingOwnCount} pending your decision`}
                        </p>
                      </div>
                    </div>
                    <Link
                      to={`/pm/line-managers/${lm.id}`}
                      state={{ from: "availability" }}
                      className="text-primary inline-flex shrink-0 items-center gap-1 text-xs font-medium whitespace-nowrap hover:underline"
                    >
                      Open Line Manager
                      <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    </Link>
                  </div>
                  {lmRosterError && (
                    <div className="border-border/60 border-b p-3">
                      <ErrorCard
                        title={`Could not load roster for ${lm.name}`}
                        message="Team availability for this manager may be incomplete. Please retry."
                        onRetry={() => void lmRosterQuery?.refetch()}
                      />
                    </div>
                  )}
                  {!hasAnyRow ? (
                    lmRosterError ? null : (
                      <p className="text-muted-foreground px-5 py-6 text-xs">
                        No recorded leave in this range matching the active filters.
                      </p>
                    )
                  ) : (
                    <>
                      <div className="hidden overflow-x-auto md:block">
                        <table className="w-full table-fixed text-sm">
                          <colgroup>
                            <col className="w-[26%]" />
                            <col className="w-[26%]" />
                            <col className="w-[22%]" />
                            <col className="w-[18%]" />
                            <col className="w-[8%]" />
                          </colgroup>
                          <thead>
                            <tr className={TABLE_HEAD_ROW_CLASS}>
                              <th className={TABLE_HEAD_CELL_CLASS}>Employee</th>
                              <th className={TABLE_HEAD_CELL_CLASS}>Clients</th>
                              <th className={TABLE_HEAD_CELL_CLASS}>Leave dates</th>
                              <th className={TABLE_HEAD_CELL_CLASS}>Status</th>
                              <th className={cn(TABLE_HEAD_CELL_CLASS, "text-right")}>View</th>
                            </tr>
                          </thead>
                          <tbody className={TABLE_BODY_DIVIDER_CLASS}>
                            {entries.map((entry) => {
                              const managerId = entry.row.line_manager_ids.find((lid) =>
                                lmById.has(lid)
                              );
                              return (
                                <tr key={entry.key} className={TABLE_ROW_HOVER_CLASS}>
                                  <td className={TABLE_BODY_CELL_CLASS}>
                                    <div className="flex min-w-0 items-center gap-2.5">
                                      <span
                                        aria-hidden="true"
                                        className="bg-muted text-foreground flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                                      >
                                        {getInitials(entry.row.user_name)}
                                      </span>
                                      <div className="min-w-0">
                                        <div className="flex items-center gap-1.5">
                                          <span className="text-foreground truncate font-medium">
                                            {renderPerson(entry.row)}
                                          </span>
                                          {entry.row.is_line_manager && (
                                            <Badge variant="secondary" className="shrink-0 text-xs">
                                              LM
                                            </Badge>
                                          )}
                                        </div>
                                        <p className="text-muted-foreground truncate text-xs">
                                          {entry.row.seniority ??
                                            formatLeaveTypeLabel(entry.row.request_type)}
                                        </p>
                                      </div>
                                    </div>
                                  </td>
                                  <td className={TABLE_BODY_CELL_CLASS}>
                                    {entry.row.clients.length === 0 ? (
                                      <span className="text-muted-foreground text-xs">—</span>
                                    ) : (
                                      <div
                                        className="flex min-w-0 items-center gap-1.5"
                                        title={entry.row.clients.join(", ")}
                                      >
                                        <span className="text-muted-foreground truncate text-xs">
                                          {entry.row.clients.slice(0, 2).join(" · ")}
                                        </span>
                                        {entry.row.clients.length > 2 && (
                                          <Badge
                                            variant="secondary"
                                            className="shrink-0 font-mono text-xs tabular-nums"
                                          >
                                            +{entry.row.clients.length - 2}
                                          </Badge>
                                        )}
                                      </div>
                                    )}
                                  </td>
                                  <td className={TABLE_BODY_CELL_CLASS}>
                                    <span className="text-foreground font-mono text-xs whitespace-nowrap tabular-nums">
                                      {formatShortDateRange(
                                        entry.row.start_date,
                                        entry.row.end_date
                                      )}{" "}
                                      <span className="text-muted-foreground">
                                        ({entry.row.days_in_window}d)
                                      </span>
                                    </span>
                                  </td>
                                  <td className={TABLE_BODY_CELL_CLASS}>
                                    {renderAvailabilityStatus(entry.bucket, entry.row)}
                                  </td>
                                  <td className={cn(TABLE_BODY_CELL_CLASS, "text-right")}>
                                    {entry.row.is_line_manager && lmById.has(entry.row.user_id) ? (
                                      <Link
                                        to={`/pm/line-managers/${entry.row.user_id}`}
                                        state={{ from: "availability" }}
                                        className="text-primary inline-flex items-center gap-0.5 text-xs font-medium hover:underline"
                                      >
                                        View
                                        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                                      </Link>
                                    ) : managerId !== undefined ? (
                                      <PmEmployeeDrawer
                                        lookup={{
                                          id: entry.row.user_id,
                                          name: entry.row.user_name,
                                          managerId,
                                        }}
                                        today={todayIso}
                                        initialTab="leave"
                                        initialLeaveMonth={leaveMonthOf(entry.row)}
                                        triggerLabel="View"
                                      />
                                    ) : (
                                      <span className="text-muted-foreground text-xs">—</span>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                            {workingMembers.map((member) => (
                              <tr
                                key={`working-${lm.id}-${member.id}`}
                                className={TABLE_ROW_HOVER_CLASS}
                              >
                                <td className={TABLE_BODY_CELL_CLASS}>
                                  <div className="flex min-w-0 items-center gap-2.5">
                                    <span
                                      aria-hidden="true"
                                      className="bg-muted text-foreground flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                                    >
                                      {getInitials(member.name)}
                                    </span>
                                    <div className="min-w-0">
                                      <span className="text-foreground block truncate font-medium">
                                        <PmEmployeeDrawer member={member} today={todayIso} />
                                      </span>
                                      <p className="text-muted-foreground truncate text-xs">
                                        {member.seniority ?? "Team member"}
                                      </p>
                                    </div>
                                  </div>
                                </td>
                                <td className={TABLE_BODY_CELL_CLASS}>
                                  {member.clients.length === 0 ? (
                                    <span className="text-muted-foreground text-xs">—</span>
                                  ) : (
                                    <div
                                      className="flex min-w-0 items-center gap-1.5"
                                      title={member.clients.join(", ")}
                                    >
                                      <span className="text-muted-foreground truncate text-xs">
                                        {member.clients.slice(0, 2).join(" · ")}
                                      </span>
                                      {member.clients.length > 2 && (
                                        <Badge
                                          variant="secondary"
                                          className="shrink-0 font-mono text-xs tabular-nums"
                                        >
                                          +{member.clients.length - 2}
                                        </Badge>
                                      )}
                                    </div>
                                  )}
                                </td>
                                <td className={TABLE_BODY_CELL_CLASS}>
                                  <span className="text-muted-foreground text-xs">
                                    No leave in range
                                  </span>
                                </td>
                                <td className={TABLE_BODY_CELL_CLASS}>
                                  <span className="text-tone-success-text inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap">
                                    <CheckCircle2
                                      className="h-3.5 w-3.5 shrink-0"
                                      aria-hidden="true"
                                    />
                                    Working
                                  </span>
                                </td>
                                <td className={cn(TABLE_BODY_CELL_CLASS, "text-right")}>
                                  <PmEmployeeDrawer
                                    member={member}
                                    today={todayIso}
                                    triggerLabel="View"
                                  />
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <div className="divide-border/50 divide-y md:hidden">
                        {entries.map((entry) => (
                          <div key={entry.key} className="space-y-2 p-4">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-foreground truncate text-sm font-medium">
                                  {renderPerson(entry.row)}
                                </p>
                                <p className="text-muted-foreground text-xs">
                                  {entry.row.is_line_manager
                                    ? "Line Manager"
                                    : (entry.row.seniority ?? "Employee")}
                                </p>
                              </div>
                              {renderAvailabilityStatus(entry.bucket, entry.row)}
                            </div>
                            <p className="text-foreground font-mono text-xs tabular-nums">
                              {formatShortDateRange(entry.row.start_date, entry.row.end_date)} (
                              {entry.row.days_in_window}d)
                            </p>
                            {entry.row.clients.length > 0 && renderClientBadges(entry.row.clients)}
                          </div>
                        ))}
                        {workingMembers.map((member) => (
                          <div key={`working-${lm.id}-${member.id}`} className="space-y-2 p-4">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-foreground truncate text-sm font-medium">
                                  <PmEmployeeDrawer member={member} today={todayIso} />
                                </p>
                                <p className="text-muted-foreground text-xs">
                                  {member.seniority ?? "Team member"}
                                </p>
                              </div>
                              <span className="text-tone-success-text inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap">
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                Working
                              </span>
                            </div>
                            <p className="text-muted-foreground text-xs">No leave in range</p>
                            {member.clients.length > 0 && renderClientBadges(member.clients)}
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </section>
              );
            })}
          </div>
        )
      ) : (
        <section
          aria-label="Availability by client"
          className="border-border bg-card overflow-hidden rounded-xl border shadow-xs"
        >
          <div className="border-border/70 flex flex-wrap items-center gap-1.5 border-b px-4 py-3 sm:px-5">
            <button
              type="button"
              aria-pressed={selectedClient === null}
              aria-label={`All clients: ${peopleWithLeave} ${peopleWithLeave === 1 ? "person" : "people"} with leave`}
              onClick={() => setSelectedClient(null)}
              className={cn(
                "focus-visible:ring-primary/40 rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:outline-none",
                selectedClient === null
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border text-muted-foreground hover:text-foreground"
              )}
            >
              All clients · {peopleWithLeave}
            </button>
            {clientCounts.map(({ client, away, assigned }) => (
              <button
                key={client}
                type="button"
                aria-pressed={selectedClient === client}
                aria-label={
                  assigned === null
                    ? `${client}: ${away} ${away === 1 ? "person" : "people"} with leave`
                    : `${client}: ${away} of ${assigned} people with leave`
                }
                onClick={() => setSelectedClient(client)}
                className={cn(
                  "focus-visible:ring-primary/40 rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:outline-none",
                  selectedClient === client
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border text-muted-foreground hover:text-foreground"
                )}
              >
                {client} · {assigned === null ? away : `${away}/${assigned}`}
              </button>
            ))}
          </div>
          {clientEntries.length === 0 ? (
            <div className="space-y-2 px-5 py-10 text-center">
              <p className="text-foreground text-sm font-medium">
                No recorded leave matches the active filters.
              </p>
              <Button type="button" size="sm" variant="outline" onClick={handleReset}>
                Reset filters
              </Button>
            </div>
          ) : (
            <>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-sm">
                  <thead>
                    <tr className={TABLE_HEAD_ROW_CLASS}>
                      <th className={TABLE_HEAD_CELL_CLASS}>Employee</th>
                      <th className={TABLE_HEAD_CELL_CLASS}>Team &amp; Line Manager</th>
                      <th className={TABLE_HEAD_CELL_CLASS}>Clients</th>
                      <th className={TABLE_HEAD_CELL_CLASS}>Leave dates</th>
                      <th className={TABLE_HEAD_CELL_CLASS}>Status</th>
                    </tr>
                  </thead>
                  <tbody className={TABLE_BODY_DIVIDER_CLASS}>
                    {clientEntries.map((entry) => {
                      const lmNames = entry.row.line_manager_ids
                        .map((id) => lmById.get(id)?.name)
                        .filter(Boolean)
                        .join(", ");
                      return (
                        <tr key={entry.key} className={TABLE_ROW_HOVER_CLASS}>
                          <td className={TABLE_BODY_CELL_CLASS}>
                            <span className="text-foreground font-medium">
                              {renderPerson(entry.row)}
                            </span>
                            {entry.row.is_line_manager && (
                              <Badge variant="secondary" className="ml-1.5 text-xs">
                                Line Manager
                              </Badge>
                            )}
                          </td>
                          <td className={TABLE_BODY_CELL_CLASS}>
                            <p className="text-foreground text-xs">
                              {entry.row.team_name ?? "No team"}
                            </p>
                            {lmNames && <p className="text-muted-foreground text-xs">{lmNames}</p>}
                          </td>
                          <td className={TABLE_BODY_CELL_CLASS}>
                            {renderClientBadges(entry.row.clients)}
                          </td>
                          <td className={TABLE_BODY_CELL_CLASS}>
                            <span className="text-foreground font-mono text-xs whitespace-nowrap tabular-nums">
                              {formatShortDateRange(entry.row.start_date, entry.row.end_date)}{" "}
                              <span className="text-muted-foreground">
                                ({entry.row.days_in_window}d)
                              </span>
                            </span>
                          </td>
                          <td className={TABLE_BODY_CELL_CLASS}>
                            {renderAvailabilityStatus(entry.bucket, entry.row)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="divide-border/50 divide-y md:hidden">
                {clientEntries.map((entry) => (
                  <div key={entry.key} className="space-y-2 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-foreground text-sm font-medium">
                        {renderPerson(entry.row)}
                      </div>
                      {renderAvailabilityStatus(entry.bucket, entry.row)}
                    </div>
                    <p className="text-muted-foreground text-xs">
                      {entry.row.team_name ?? "No team"}
                    </p>
                    <p className="text-foreground font-mono text-xs tabular-nums">
                      {formatShortDateRange(entry.row.start_date, entry.row.end_date)} (
                      {entry.row.days_in_window}d)
                    </p>
                    {entry.row.clients.length > 0 && renderClientBadges(entry.row.clients)}
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
};

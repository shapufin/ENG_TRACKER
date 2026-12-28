import React, { useCallback, useMemo, useState } from "react";
import { useQueries, useQuery, type UseQueryResult } from "@tanstack/react-query";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { KpiStrip } from "@/components/ui/KpiStrip";
import { currentBusinessDateISO } from "@/lib/date-format-utils";
import {
  AVAILABILITY_MAX_WINDOW_DAYS,
  buildTeamAvailabilityCsv,
  diffIsoDays,
  getAvailabilityPresetRange,
  triggerCsvDownload,
  type AvailabilityPreset,
} from "@/lib/pmLeaveUtils";
import {
  pmWorkspaceService,
  type PmLineManagerTeamResponse,
  type PmTeamMember,
} from "@/services/pmWorkspaceService";
import { PmAvailabilityGroupCard } from "./PmAvailabilityGroup";
import { PmAvailabilityToolbar } from "./PmAvailabilityToolbar";
import { TimelineLegend } from "./PmTeamLeaveTimeline";
import { PmWorkspaceHeader } from "./PmWorkspaceHeader";
import {
  clientsOf,
  computeAvailabilityStats,
  countPeople,
  filterAvailabilityGroups,
  rowSearchParts,
  searchMatcher,
  TIMELINE_MAX_DAYS,
  type Grouping,
  type StatusFilter,
} from "./pmAvailability";

/** A refetch refused or not found means the cached roster is no longer the viewer's to see. */
const isAccessLost = (error: unknown) =>
  [403, 404].includes((error as { response?: { status?: number } } | null)?.response?.status ?? 0);
const usableRoster = (query: UseQueryResult<PmLineManagerTeamResponse>) =>
  isAccessLost(query.error) ? undefined : query.data;

export const PmTeamAvailabilityPage: React.FC = () => {
  const initialToday = currentBusinessDateISO();
  const [preset, setPreset] = useState<AvailabilityPreset | null>("next_14d");
  const [range, setRange] = useState(() => getAvailabilityPresetRange("next_14d", initialToday));
  const [grouping, setGrouping] = useState<Grouping>("line_manager");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [search, setSearch] = useState("");
  const [client, setClient] = useState<string | null>(null);
  const { from, to } = range;

  const rangeDays = diffIsoDays(from, to) + 1;
  const rangeError =
    rangeDays > AVAILABILITY_MAX_WINDOW_DAYS
      ? `Choose ${AVAILABILITY_MAX_WINDOW_DAYS} days or fewer.`
      : null;
  const compact = rangeDays > TIMELINE_MAX_DAYS;

  const lmQuery = useQuery({
    queryKey: ["pm", "workspace", "line-managers"],
    queryFn: () => pmWorkspaceService.getLineManagers(),
  });
  const leaveQuery = useQuery({
    queryKey: ["pm", "workspace", "leave", { from, to }],
    queryFn: () => pmWorkspaceService.getLeaveWindow({ from, to }),
    enabled: rangeError === null,
  });
  const lineManagers = useMemo(() => lmQuery.data?.results ?? [], [lmQuery.data]);
  // A stable `combine` keeps the rosters, and so the groups, between renders.
  const combineRosters = useCallback((results: UseQueryResult<PmLineManagerTeamResponse>[]) => {
    const map = new Map<number, PmTeamMember[]>();
    for (const query of results) {
      const data = usableRoster(query);
      if (data) map.set(data.line_manager_id, data.results);
    }
    return { results, rosters: map };
  }, []);
  const { results: rosterQueries, rosters } = useQueries({
    queries: lineManagers.map((lm) => ({
      queryKey: ["pm", "workspace", "line-managers", lm.id, "team"],
      queryFn: () => pmWorkspaceService.getLineManagerTeam(lm.id),
    })),
    combine: combineRosters,
  });
  const failedRosters = rosterQueries.filter((query) => query.isError && !usableRoster(query));

  const today = leaveQuery.data?.business_today ?? lmQuery.data?.business_today ?? initialToday;
  const rows = useMemo(() => leaveQuery.data?.results ?? [], [leaveQuery.data]);
  const holidays = useMemo(() => new Set(leaveQuery.data?.holidays ?? []), [leaveQuery.data]);
  const lmNames = useMemo(
    () => new Map(lineManagers.map((lm) => [lm.id, lm.name])),
    [lineManagers]
  );
  const onlyClient = grouping === "client" ? client : null;
  const clientOptions = useMemo(
    () =>
      [
        ...new Set([...rows.flatMap((row) => clientsOf(row.clients)), ...(client ? [client] : [])]),
      ].sort((a, b) => a.localeCompare(b)),
    [client, rows]
  );
  const stats = useMemo(
    () =>
      rangeError
        ? []
        : computeAvailabilityStats({
            grouping,
            rows,
            lineManagers,
            rosters,
            status,
            from,
            to,
            holidays,
            client: onlyClient,
          }),
    [from, grouping, holidays, lineManagers, onlyClient, rangeError, rosters, rows, status, to]
  );
  const groups = useMemo(
    () => filterAvailabilityGroups(stats, grouping, search, lineManagers),
    [grouping, lineManagers, search, stats]
  );
  const exportEntries = groups.flatMap((group) =>
    group.rows.map((row) => ({ groupLabel: group.name, row }))
  );
  const managerIds = useMemo(() => new Set(lineManagers.map((lm) => lm.id)), [lineManagers]);
  const members = useMemo(() => [...rosters.values()].flat(), [rosters]);

  // Rosters only add team totals, so the leave rows do not wait for them.
  const isLoading = lmQuery.isLoading || (rangeError === null && leaveQuery.isLoading);
  const hasError = lmQuery.isError || leaveQuery.isError;
  const ready = !rangeError && !hasError && !isLoading;

  const applyPreset = (next: AvailabilityPreset) => {
    setPreset(next);
    setRange(getAvailabilityPresetRange(next, today));
  };
  const handleReset = () => {
    applyPreset("next_14d");
    setGrouping("line_manager");
    setStatus("all");
    setSearch("");
    setClient(null);
  };
  const handleExport = () => {
    const csv = buildTeamAvailabilityCsv(exportEntries, {
      lineManagerNamesById: lmNames,
      from,
      to,
    });
    triggerCsvDownload(`team-availability-${from}-to-${to}.csv`, csv);
  };

  // Figures follow the search and the chosen client, not the status chips: each one already
  // names its status.
  const shown = useMemo(() => {
    const matches = searchMatcher(search);
    return rows.filter(
      (row) =>
        row.line_manager_ids.some((id) => lmNames.has(id)) &&
        (!onlyClient || clientsOf(row.clients).includes(onlyClient)) &&
        matches(rowSearchParts(row, lmNames))
    );
  }, [lmNames, onlyClient, rows, search]);
  const todayShown = from <= today && today <= to;
  const waiting = shown.filter((row) => row.status === "pending");
  const people = (count: number) => (count === 1 ? "person" : "people");
  const outToday = countPeople(
    shown.filter(
      (row) => row.status === "approved" && row.start_date <= today && row.end_date >= today
    )
  );
  const outInPeriod = countPeople(shown);

  return (
    <div className="space-y-5">
      <PmWorkspaceHeader
        activeView="team-availability"
        title="Team availability"
        subtitle="Who is out, and when, across your paired Line Managers' teams."
      />

      <PmAvailabilityToolbar
        preset={preset}
        onPreset={applyPreset}
        from={from}
        to={to}
        onRange={(next) => {
          if (!next.from) return;
          setPreset(null);
          setRange({ from: next.from, to: next.to || next.from });
        }}
        grouping={grouping}
        onGrouping={setGrouping}
        status={status}
        onStatus={setStatus}
        search={search}
        onSearch={setSearch}
        clients={clientOptions}
        client={client}
        onClient={setClient}
        onReset={handleReset}
        exportCount={exportEntries.length}
        exportDisabled={!ready || exportEntries.length === 0}
        onExport={handleExport}
      />

      {rangeError ? (
        <p role="alert" className="text-tone-danger-text text-xs font-medium">
          {rangeError}
        </p>
      ) : hasError ? (
        <ErrorCard
          title="Could not load team availability"
          message="Leave data could not be retrieved. Errors are never shown as zero absences."
          onRetry={() => {
            void lmQuery.refetch();
            void leaveQuery.refetch();
          }}
        />
      ) : isLoading ? (
        <div className="space-y-3" aria-busy="true" aria-label="Loading team availability">
          {[0, 1].map((idx) => (
            <div key={idx} className="bg-muted h-32 animate-pulse rounded-xl" />
          ))}
        </div>
      ) : lineManagers.length === 0 ? (
        <div className="border-border bg-card rounded-xl border p-10 text-center text-sm">
          <p className="text-foreground font-medium">No Line Managers paired with your account.</p>
        </div>
      ) : (
        <div className="space-y-4">
          <KpiStrip
            ariaLabel="Availability figures"
            items={[
              {
                id: "today",
                label: "Out today",
                value: todayShown ? String(outToday) : "—",
                subtext: todayShown ? "approved leave" : "today is outside these dates",
              },
              {
                id: "period",
                label: "Out in period",
                value: String(outInPeriod),
                unit: people(outInPeriod),
                subtext: "approved or waiting",
              },
              {
                id: "you",
                label: "Waiting for you",
                value: String(waiting.filter((row) => row.is_line_manager).length),
                subtext: "Line Manager requests",
              },
              {
                id: "lm",
                label: "Waiting for LM",
                value: String(waiting.filter((row) => !row.is_line_manager).length),
                subtext: "employee requests",
              },
            ]}
          />
          {compact ? (
            <p className="text-muted-foreground text-xs">
              More than {TIMELINE_MAX_DAYS} days are shown as a list.
            </p>
          ) : (
            <TimelineLegend />
          )}
          {grouping === "client" && failedRosters.length > 0 && (
            <ErrorCard
              title="Could not load some team rosters"
              message="Totals and people not on leave are left out until every roster loads."
              onRetry={() => failedRosters.forEach((query) => void query.refetch())}
            />
          )}
          {groups.length === 0 ? (
            <p className="border-border bg-card text-foreground rounded-xl border p-10 text-center text-sm font-medium">
              No recorded leave matches the active filters.
            </p>
          ) : (
            groups.map((group) => {
              const rosterQuery = group.lm
                ? rosterQueries[lineManagers.findIndex((lm) => lm.id === group.lm!.id)]
                : undefined;
              return (
                <PmAvailabilityGroupCard
                  key={group.key}
                  group={group}
                  from={from}
                  to={to}
                  today={today}
                  managerIds={managerIds}
                  members={members}
                  holidays={holidays}
                  lineManagerNames={lmNames}
                  compact={compact}
                  rosterLoading={
                    rosterQuery
                      ? rosterQuery.isLoading
                      : rosterQueries.some((query) => query.isLoading)
                  }
                  onRetryRoster={
                    rosterQuery?.isError && !usableRoster(rosterQuery)
                      ? () => void rosterQuery.refetch()
                      : undefined
                  }
                />
              );
            })
          )}
        </div>
      )}
    </div>
  );
};

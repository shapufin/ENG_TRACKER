import { Card } from "@/components/ui/card";
import { useLocation } from "react-router-dom";
import React, { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { currentBusinessDateISO } from "@/lib/date-format-utils";
import {
  buildTeamAvailabilityCsv,
  getAvailabilityPresetRange,
  triggerCsvDownload,
  type AvailabilityPreset,
} from "@/lib/pmLeaveUtils";
import { pmWorkspaceService } from "@/services/pmWorkspaceService";
import { PmLeaveRowPerson } from "./PmAvailabilityPerson";
import { PmAvailabilityResults } from "./PmAvailabilityResults";
import { PmAvailabilityToolbar } from "./PmAvailabilityToolbar";
import {
  count,
  countPeople,
  groupByTeam,
  managerNames,
  rangeProblem,
  selectLeave,
  type LeaveFilters,
} from "./pmAvailability";

const NO_FILTERS: LeaveFilters = { managerId: null, status: "all", search: "" };

const isRefused = (error: unknown) =>
  (error as { response?: { status?: number } } | null)?.response?.status === 403;

function Notice({ text, children }: { text: string; children?: React.ReactNode }) {
  return (
    <Card className="flex flex-col items-center gap-3 p-10 text-center">
      <p className="text-foreground text-sm font-medium">{text}</p>
      {children}
    </Card>
  );
}

/** The business day, also when the page stays open past midnight in Tirane. */
const useBusinessDay = () => {
  const [day, setDay] = useState(() => currentBusinessDateISO());
  const refresh = () => setDay(currentBusinessDateISO());
  useEffect(() => {
    const timer = setInterval(refresh, 60_000);
    return () => clearInterval(timer);
  }, []);
  return [day, refresh] as const;
};

export interface AvailabilityView {
  period: AvailabilityPreset | { from: string; to: string };
  filters: typeof NO_FILTERS;
}

export const PmTeamAvailabilityPage: React.FC = () => {
  const [today, refreshToday] = useBusinessDay();
  /** A preset follows the day; dates picked by hand stay. */
  /** Handed back by a Line Manager's page, so a comparison goes on where it was. */
  const returned = (useLocation().state as { view?: AvailabilityView } | null)?.view;
  const [period, setPeriod] = useState<AvailabilityView["period"]>(returned?.period ?? "next_14d");
  const [chosen, setChosen] = useState(returned?.filters ?? NO_FILTERS);
  const preset = typeof period === "string" ? period : null;
  const { from, to } =
    typeof period === "string" ? getAvailabilityPresetRange(period, today) : period;
  const rangeError = rangeProblem(from, to);

  const managersQuery = useQuery({
    queryKey: ["pm", "workspace", "line-managers"],
    queryFn: () => pmWorkspaceService.getLineManagers(),
  });
  const names = useMemo(
    () => new Map((managersQuery.data?.results ?? []).map((lm) => [lm.id, lm.name])),
    [managersQuery.data]
  );
  const managerIds = useMemo(() => new Set(names.keys()), [names]);
  const canAsk = rangeError === null && names.size > 0;
  const leaveQuery = useQuery({
    // With the pairings in the key, a list of earlier ones is never shown for today's.
    queryKey: [
      "pm",
      "workspace",
      "leave",
      { from, to, managers: [...managerIds].sort((a, b) => a - b) },
    ],
    queryFn: () => pmWorkspaceService.getLeaveWindow({ from, to }),
    enabled: canAsk,
  });

  const refused = isRefused(managersQuery.error) || isRefused(leaveQuery.error);
  const failed = managersQuery.isError || leaveQuery.isError;
  const loading = managersQuery.isLoading || leaveQuery.isLoading;
  const ready = !failed && !loading && rangeError === null;

  // A Line Manager no longer paired cannot stay on as a criterion nobody sees.
  const filters =
    chosen.managerId !== null && !names.has(chosen.managerId)
      ? { ...chosen, managerId: null }
      : chosen;
  // A failed refresh keeps its old data in the cache; it is not shown.
  const allRows = ((ready && leaveQuery.data?.results) || []).filter((row) =>
    row.line_manager_ids.some((id) => names.has(id))
  );
  const rows = selectLeave(allRows, filters, names);
  const teams = groupByTeam(rows, names);
  const applyPreset = (next: AvailabilityPreset) => {
    refreshToday();
    setPeriod(next);
  };
  const isDefault =
    preset === "next_14d" &&
    filters.managerId === null &&
    filters.status === "all" &&
    filters.search === "";
  const reset = () => {
    applyPreset("next_14d");
    setChosen(NO_FILTERS);
  };
  const exportCsv = () => {
    const csv = buildTeamAvailabilityCsv(
      teams
        .flatMap((team) => team.people.flat())
        .map((row) => ({ groupLabel: managerNames(row, names).join("; "), row })),
      { lineManagerNamesById: names, from, to }
    );
    triggerCsvDownload(`team-availability-${from}-to-${to}.csv`, csv);
  };

  const body = () => {
    if (rangeError)
      return (
        <p role="alert" className="text-tone-danger-text text-xs font-medium">
          {rangeError}
        </p>
      );
    if (failed)
      return (
        <Notice text="Couldn’t load leave.">
          <Button
            type="button"
            variant="outline"
            size="control"
            onClick={() => {
              void managersQuery.refetch();
              if (canAsk) void leaveQuery.refetch();
            }}
          >
            Retry
          </Button>
        </Notice>
      );
    if (loading)
      return (
        <div role="status" aria-busy="true" className="space-y-2">
          <p className="text-muted-foreground text-xs">Loading leave…</p>
          <div aria-hidden="true" className="bg-muted h-40 animate-pulse rounded-xl" />
        </div>
      );
    if (names.size === 0) return <Notice text="No Line Managers are paired with you." />;
    if (allRows.length === 0) return <Notice text="No leave recorded for these dates." />;
    return (
      <>
        <p role="status" className="text-muted-foreground text-xs">
          {count(rows.length, "request", "requests")} ·{" "}
          {count(countPeople(rows), "person", "people")}
        </p>
        {rows.length === 0 ? (
          <Notice text="No leave matches your filters.">
            <Button type="button" variant="outline" size="control" onClick={reset}>
              Reset
            </Button>
          </Notice>
        ) : (
          <PmAvailabilityResults
            teams={teams}
            names={names}
            renderPerson={(row) => (
              <PmLeaveRowPerson
                row={row}
                managerIds={managerIds}
                today={today}
                from={from}
                view={{ period, filters: chosen }}
              />
            )}
          />
        )}
      </>
    );
  };

  return (
    <div className="space-y-4">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-foreground text-page-title font-bold tracking-tight">
            Team availability
          </h1>
          <p className="text-muted-foreground mt-0.5 text-xs">
            Recorded leave only. Pending requests may change.
          </p>
        </div>
        {!refused && (
          <Button
            type="button"
            variant="outline"
            size="control"
            className="shrink-0"
            disabled={rows.length === 0}
            onClick={exportCsv}
          >
            <Download className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            {ready ? `Export CSV (${rows.length})` : "Export CSV"}
          </Button>
        )}
      </header>
      {refused ? (
        <Notice text="You no longer have access to this page." />
      ) : (
        <>
          <PmAvailabilityToolbar
            preset={preset}
            onPreset={applyPreset}
            from={from}
            to={to}
            onRange={setPeriod}
            filters={filters}
            onFilters={(change) => setChosen({ ...filters, ...change })}
            managers={names}
            onReset={isDefault ? undefined : reset}
          />
          {body()}
        </>
      )}
    </div>
  );
};

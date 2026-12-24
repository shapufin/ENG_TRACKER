import React, { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Download, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { SearchField } from "@/components/ui/SearchField";
import { SegmentedSwitch } from "@/components/ui/SegmentedSwitch";
import {
  TABLE_BODY_CELL_CLASS,
  TABLE_BODY_DIVIDER_CLASS,
  TABLE_HEAD_CELL_CLASS,
  TABLE_HEAD_ROW_CLASS,
  TABLE_ROW_HOVER_CLASS,
} from "@/components/ui/tableStyles";
import { currentBusinessDateISO } from "@/lib/date-format-utils";
import {
  buildLineManagersCsv,
  getInitials,
  pmSlaStateOf,
  triggerCsvDownload,
} from "@/lib/pmLeaveUtils";
import { cn } from "@/lib/utils";
import { leaveService } from "@/services/leaveService";
import { pmWorkspaceService } from "@/services/pmWorkspaceService";
import { PmDecisionTable } from "./PmDecisionTable";
import { PmSlaPill } from "./PmSlaPill";
import { usePmPendingOverlaps } from "./usePmPendingOverlaps";
import { usePmSla } from "./usePmSla";
import { PmWorkspaceHeader } from "./PmWorkspaceHeader";

type ManagerFilter = "all" | "breached" | "near_sla" | "healthy";

export const PmLineManagersPage: React.FC = () => {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<ManagerFilter>("all");
  const fallbackToday = currentBusinessDateISO();

  const lmQuery = useQuery({
    queryKey: ["pm", "workspace", "line-managers"],
    queryFn: () => pmWorkspaceService.getLineManagers(),
  });

  const pendingQuery = useQuery({
    queryKey: ["pm", "leave", { status: "pending", page: 1, page_size: 50 }],
    queryFn: () => leaveService.getPmRequests({ status: "pending", page: 1, page_size: 50 }),
  });

  const todayIso = lmQuery.data?.business_today ?? fallbackToday;
  const lineManagers = useMemo(() => lmQuery.data?.results ?? [], [lmQuery.data]);
  const pendingRequests = useMemo(() => pendingQuery.data?.results ?? [], [pendingQuery.data]);
  const pendingTotal = pendingQuery.data?.count ?? pendingRequests.length;

  const overlaps = usePmPendingOverlaps(pendingRequests);
  const { slaById, isLoading: slaLoading } = usePmSla();

  const counts = useMemo(
    () => ({
      all: lineManagers.length,
      breached: lineManagers.filter((lm) => pmSlaStateOf(slaById.get(lm.id)) === "breached").length,
      near_sla: lineManagers.filter((lm) => pmSlaStateOf(slaById.get(lm.id)) === "near_sla").length,
      healthy: lineManagers.filter((lm) => pmSlaStateOf(slaById.get(lm.id)) === "healthy").length,
    }),
    [lineManagers, slaById]
  );

  const filteredManagers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return lineManagers.filter((lm) => {
      if (!slaLoading && filter !== "all" && pmSlaStateOf(slaById.get(lm.id)) !== filter)
        return false;
      if (!q) return true;
      const haystack = [lm.name, lm.team_name ?? "", ...lm.clients].join(" ").toLowerCase();
      return haystack.includes(q);
    });
  }, [filter, lineManagers, search, slaById, slaLoading]);

  return (
    <div className="space-y-6">
      <PmWorkspaceHeader
        activeView="line-managers"
        title="Line Managers"
        subtitle="Pending Line Manager leave decisions and paired teams."
      />

      <PmDecisionTable
        requests={pendingRequests}
        totalCount={pendingTotal}
        lineManagers={lineManagers}
        {...overlaps}
        todayIso={todayIso}
        isLoading={pendingQuery.isLoading}
        isError={pendingQuery.isError}
        onRetry={() => {
          void pendingQuery.refetch();
          void lmQuery.refetch();
        }}
        maxVisibleRows={4}
        showViewAll
      />

      <section
        aria-label="Paired Line Managers"
        className="border-border bg-card overflow-hidden rounded-xl border shadow-xs"
      >
        <div className="border-border/70 flex flex-col gap-3 border-b px-4 py-3 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-2">
            <h2 className="text-foreground text-base font-semibold">Paired Line Managers</h2>
            <Badge variant="secondary" className="font-mono text-xs tabular-nums">
              {lineManagers.length}
            </Badge>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <SearchField
              value={search}
              onChange={setSearch}
              placeholder="Search manager, team, client..."
              aria-label="Search Line Managers by name, team, or assigned client"
              className="sm:w-72"
            />
            <SegmentedSwitch<ManagerFilter>
              ariaLabel="Filter paired Line Managers by SLA status"
              size="xs"
              tone="ink"
              value={filter}
              onChange={setFilter}
              options={[
                { value: "all", label: `All (${counts.all})` },
                { value: "breached", label: `Breached (${slaLoading ? "…" : counts.breached})` },
                { value: "near_sla", label: `Near SLA (${slaLoading ? "…" : counts.near_sla})` },
                { value: "healthy", label: `Healthy (${slaLoading ? "…" : counts.healthy})` },
              ]}
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={
                lmQuery.isLoading || lmQuery.isError || slaLoading || filteredManagers.length === 0
              }
              onClick={() =>
                triggerCsvDownload(
                  `pm-line-managers-${todayIso}.csv`,
                  buildLineManagersCsv(filteredManagers, slaById)
                )
              }
            >
              <Download className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
              Export table CSV ({filteredManagers.length})
            </Button>
          </div>
        </div>

        {lmQuery.isLoading ? (
          <div className="space-y-3 p-5" aria-busy="true" aria-label="Loading paired Line Managers">
            {[0, 1, 2].map((idx) => (
              <div key={idx} className="bg-muted h-12 animate-pulse rounded-md" />
            ))}
          </div>
        ) : lmQuery.isError ? (
          <div className="p-4">
            <ErrorCard
              title="Could not load paired Line Managers"
              message="Please retry to load your paired teams."
              onRetry={() => void lmQuery.refetch()}
            />
          </div>
        ) : lineManagers.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-1.5 px-4 py-10 text-center">
            <Users className="text-muted-foreground h-7 w-7" aria-hidden="true" />
            <p className="text-foreground text-sm font-medium">
              No Line Managers paired with your account yet.
            </p>
            <p className="text-muted-foreground text-xs">
              Ask an administrator to add pairings in Admin → PM Assignments.
            </p>
          </div>
        ) : filteredManagers.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center">
            <p className="text-foreground text-sm font-medium">
              No Line Managers match your filter.
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setSearch("");
                setFilter("all");
              }}
            >
              Reset filters
            </Button>
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className={TABLE_HEAD_ROW_CLASS}>
                    <th className={TABLE_HEAD_CELL_CLASS}>Line Manager &amp; team</th>
                    <th className={TABLE_HEAD_CELL_CLASS}>SLA status</th>
                    <th className={cn(TABLE_HEAD_CELL_CLASS, "text-right")}>Queue</th>
                    <th className={cn(TABLE_HEAD_CELL_CLASS, "text-right")}>Waiting on you</th>
                    <th className={cn(TABLE_HEAD_CELL_CLASS, "text-right")}>Away today</th>
                    <th className={cn(TABLE_HEAD_CELL_CLASS, "hidden lg:table-cell")}>Clients</th>
                    <th className={cn(TABLE_HEAD_CELL_CLASS, "text-right")}>Action</th>
                  </tr>
                </thead>
                <tbody className={TABLE_BODY_DIVIDER_CLASS}>
                  {filteredManagers.map((lm) => {
                    const status = pmSlaStateOf(slaById.get(lm.id));
                    const teamQueueCount = lm.team_queue_count ?? 0;
                    return (
                      <tr key={lm.id} className={TABLE_ROW_HOVER_CLASS}>
                        <td className={TABLE_BODY_CELL_CLASS}>
                          <div className="flex items-center gap-2.5">
                            <span
                              aria-hidden="true"
                              className="bg-muted text-foreground flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                            >
                              {getInitials(lm.name)}
                            </span>
                            <div className="min-w-0">
                              <Link
                                to={`/pm/line-managers/${lm.id}`}
                                className="text-foreground block truncate font-medium hover:underline"
                              >
                                {lm.name}
                              </Link>
                              <p className="text-muted-foreground truncate text-xs">
                                {lm.team_name ?? "No team"} · {lm.team_size} member
                                {lm.team_size === 1 ? "" : "s"}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className={TABLE_BODY_CELL_CLASS}>
                          <PmSlaPill status={status} loading={slaLoading} />
                        </td>
                        <td className={cn(TABLE_BODY_CELL_CLASS, "text-right")}>
                          <span className="text-foreground font-mono text-xs font-semibold tabular-nums">
                            {teamQueueCount}
                          </span>
                        </td>
                        <td className={cn(TABLE_BODY_CELL_CLASS, "text-right")}>
                          <span
                            className={cn(
                              "font-mono text-xs font-semibold tabular-nums",
                              lm.pending_leave_count > 0 ? "text-primary" : "text-muted-foreground"
                            )}
                          >
                            {lm.pending_leave_count}
                          </span>
                        </td>
                        <td className={cn(TABLE_BODY_CELL_CLASS, "text-right")}>
                          <span
                            className={cn(
                              "font-mono text-xs font-semibold tabular-nums",
                              lm.away_today > 0 ? "text-tone-warning-text" : "text-muted-foreground"
                            )}
                          >
                            {lm.away_today}
                          </span>
                        </td>
                        <td className={cn(TABLE_BODY_CELL_CLASS, "hidden lg:table-cell")}>
                          {lm.clients.length === 0 ? (
                            <span className="text-muted-foreground text-xs">No clients</span>
                          ) : (
                            <span className="text-muted-foreground text-xs whitespace-nowrap">
                              {lm.clients.slice(0, 2).join(" · ")}
                              {lm.clients.length > 2 ? ` +${lm.clients.length - 2}` : ""}
                            </span>
                          )}
                        </td>
                        <td className={cn(TABLE_BODY_CELL_CLASS, "text-right")}>
                          <Link
                            to={`/pm/line-managers/${lm.id}`}
                            className="text-primary inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap hover:underline"
                          >
                            Open
                            <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="divide-border/50 divide-y md:hidden">
              {filteredManagers.map((lm) => {
                const status = pmSlaStateOf(slaById.get(lm.id));
                return (
                  <div key={lm.id} className="space-y-2 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <Link
                          to={`/pm/line-managers/${lm.id}`}
                          className="text-foreground block truncate text-sm font-medium hover:underline"
                        >
                          {lm.name}
                        </Link>
                        <p className="text-muted-foreground truncate text-xs">
                          {lm.team_name ?? "No team"} · {lm.team_size} member
                          {lm.team_size === 1 ? "" : "s"}
                        </p>
                      </div>
                      <PmSlaPill status={status} loading={slaLoading} />
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div>
                        <span className="text-muted-foreground block">Queue</span>
                        <span className="text-foreground font-mono font-medium tabular-nums">
                          {lm.team_queue_count ?? 0}
                        </span>
                      </div>
                      <div>
                        <span className="text-muted-foreground block">Waiting on you</span>
                        <span className="text-primary font-mono font-medium tabular-nums">
                          {lm.pending_leave_count}
                        </span>
                      </div>
                      <div>
                        <span className="text-muted-foreground block">Away today</span>
                        <span className="text-foreground font-mono font-medium tabular-nums">
                          {lm.away_today}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-0.5 text-xs">
                      <span className="text-muted-foreground truncate">
                        {lm.clients.length > 0
                          ? `${lm.clients.slice(0, 2).join(" · ")}${lm.clients.length > 2 ? ` +${lm.clients.length - 2}` : ""}`
                          : "No clients"}
                      </span>
                      <Link
                        to={`/pm/line-managers/${lm.id}`}
                        className="text-primary inline-flex shrink-0 items-center gap-1 font-medium hover:underline"
                      >
                        Open
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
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
};

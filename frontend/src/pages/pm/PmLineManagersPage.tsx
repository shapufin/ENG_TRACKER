import React, { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { SearchField } from "@/components/ui/SearchField";
import {
  TABLE_BODY_CELL_CLASS,
  TABLE_BODY_DIVIDER_CLASS,
  TABLE_HEAD_CELL_CLASS,
  TABLE_HEAD_ROW_CLASS,
  TABLE_ROW_HOVER_CLASS,
} from "@/components/ui/tableStyles";
import { currentBusinessDateISO } from "@/lib/date-format-utils";
import { getInitials, shiftIsoDate } from "@/lib/pmLeaveUtils";
import { cn } from "@/lib/utils";
import { leaveService } from "@/services/leaveService";
import { pmWorkspaceService, type PmLineManagerSummary } from "@/services/pmWorkspaceService";
import { PmDecisionTable } from "./PmDecisionTable";
import { PmWorkspaceHeader } from "./PmWorkspaceHeader";

type ManagerFilter = "all" | "pending" | "away";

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

  // Compute overlap lookup window covering every listed pending LM request (capped <= 400 days).
  const overlapWindow = useMemo(() => {
    if (pendingRequests.length === 0) {
      return { from: todayIso, to: shiftIsoDate(todayIso, 30) };
    }
    let minStart = pendingRequests[0].start_date;
    let maxEnd = pendingRequests[0].end_date;
    for (const req of pendingRequests) {
      if (req.start_date < minStart) minStart = req.start_date;
      if (req.end_date > maxEnd) maxEnd = req.end_date;
    }
    const maxAllowedEnd = shiftIsoDate(minStart, 399);
    return { from: minStart, to: maxEnd > maxAllowedEnd ? maxAllowedEnd : maxEnd };
  }, [pendingRequests, todayIso]);

  const leaveWindowQuery = useQuery({
    queryKey: ["pm", "workspace", "leave", overlapWindow],
    queryFn: () => pmWorkspaceService.getLeaveWindow(overlapWindow),
    enabled: pendingRequests.length > 0,
  });

  const counts = useMemo(
    () => ({
      all: lineManagers.length,
      pending: lineManagers.filter((lm) => lm.pending_leave_count > 0).length,
      away: lineManagers.filter((lm) => lm.on_leave_today).length,
    }),
    [lineManagers]
  );

  const filteredManagers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return lineManagers.filter((lm) => {
      if (filter === "pending" && lm.pending_leave_count <= 0) return false;
      if (filter === "away" && !lm.on_leave_today) return false;
      if (!q) return true;
      const haystack = [lm.name, lm.team_name ?? "", ...lm.clients].join(" ").toLowerCase();
      return haystack.includes(q);
    });
  }, [filter, lineManagers, search]);

  const renderBalance = (lm: PmLineManagerSummary) => {
    if (!lm.balance) {
      return <span className="text-muted-foreground text-xs">Unavailable</span>;
    }
    const total = lm.balance.allowance + lm.balance.carry_over;
    return (
      <div className="font-mono text-xs whitespace-nowrap tabular-nums">
        <span className="text-foreground font-medium">{lm.balance.remaining}d left</span>
        <span className="text-muted-foreground">
          {" "}
          · {lm.balance.used}/{total}d
        </span>
      </div>
    );
  };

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
        windowRows={leaveWindowQuery.data?.results ?? []}
        overlapWindow={leaveWindowQuery.data}
        overlapStatus={
          leaveWindowQuery.isError ? "error" : leaveWindowQuery.isPending ? "loading" : "ready"
        }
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
              className="sm:w-64"
            />
            <div
              role="group"
              aria-label="Filter paired Line Managers"
              className="border-border bg-muted/40 inline-flex rounded-lg border p-0.5"
            >
              {(
                [
                  { id: "all", label: `All (${counts.all})` },
                  { id: "pending", label: `Pending leave (${counts.pending})` },
                  { id: "away", label: `Away today (${counts.away})` },
                ] as Array<{ id: ManagerFilter; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={filter === tab.id}
                  onClick={() => setFilter(tab.id)}
                  className={cn(
                    "focus-visible:ring-primary/40 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:outline-none",
                    filter === tab.id
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>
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
                    <th className={TABLE_HEAD_CELL_CLASS}>Availability</th>
                    <th className={TABLE_HEAD_CELL_CLASS}>Waiting on you</th>
                    <th className={TABLE_HEAD_CELL_CLASS}>Away today</th>
                    <th className={TABLE_HEAD_CELL_CLASS}>Annual balance</th>
                    <th className={cn(TABLE_HEAD_CELL_CLASS, "hidden lg:table-cell")}>Clients</th>
                  </tr>
                </thead>
                <tbody className={TABLE_BODY_DIVIDER_CLASS}>
                  {filteredManagers.map((lm) => (
                    <tr key={lm.id} className={TABLE_ROW_HOVER_CLASS}>
                      <td className={TABLE_BODY_CELL_CLASS}>
                        <div className="flex items-center gap-2.5">
                          <span
                            aria-hidden="true"
                            className="bg-primary/10 text-primary flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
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
                        {lm.on_leave_today ? (
                          <Badge variant="outline" className="text-tone-warning-text text-xs">
                            On leave today
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-tone-success-text text-xs">
                            Working
                          </Badge>
                        )}
                      </td>
                      <td className={TABLE_BODY_CELL_CLASS}>
                        {lm.pending_leave_count > 0 ? (
                          <div className="font-mono text-xs whitespace-nowrap tabular-nums">
                            <span className="text-primary font-semibold">
                              {lm.pending_leave_count}
                            </span>
                            {lm.oldest_pending_days !== null && (
                              <span className="text-muted-foreground">
                                {" "}
                                · Oldest {lm.oldest_pending_days}d
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-muted-foreground font-mono text-xs tabular-nums">
                            0
                          </span>
                        )}
                      </td>
                      <td className={TABLE_BODY_CELL_CLASS}>
                        <span className="text-foreground font-mono text-xs whitespace-nowrap tabular-nums">
                          {lm.away_today} / {lm.team_size}
                        </span>
                      </td>
                      <td className={TABLE_BODY_CELL_CLASS}>{renderBalance(lm)}</td>
                      <td className={cn(TABLE_BODY_CELL_CLASS, "hidden lg:table-cell")}>
                        {lm.clients.length === 0 ? (
                          <span className="text-muted-foreground text-xs">No clients</span>
                        ) : (
                          <div className="flex flex-wrap items-center gap-1">
                            {lm.clients.slice(0, 2).map((client) => (
                              <Badge key={client} variant="outline" className="text-xs font-normal">
                                {client}
                              </Badge>
                            ))}
                            {lm.clients.length > 2 && (
                              <span className="text-muted-foreground text-xs">
                                +{lm.clients.length - 2}
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="divide-border/50 divide-y md:hidden">
              {filteredManagers.map((lm) => (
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
                    {lm.on_leave_today ? (
                      <Badge variant="outline" className="text-tone-warning-text text-xs">
                        On leave
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-tone-success-text text-xs">
                        Working
                      </Badge>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <span className="text-muted-foreground">Waiting on you: </span>
                      <span className="text-foreground font-mono font-medium tabular-nums">
                        {lm.pending_leave_count}
                        {lm.oldest_pending_days !== null ? ` (${lm.oldest_pending_days}d)` : ""}
                      </span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Away today: </span>
                      <span className="text-foreground font-mono font-medium tabular-nums">
                        {lm.away_today}/{lm.team_size}
                      </span>
                    </div>
                  </div>
                  {renderBalance(lm)}
                </div>
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
};

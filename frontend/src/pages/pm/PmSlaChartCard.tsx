import React, { useMemo, useState } from "react";
import { AlertTriangle, Clock } from "lucide-react";
import { pmSlaStateOf, type PmSlaState } from "@/lib/pmLeaveUtils";
import { cn } from "@/lib/utils";
import type { PmLineManagerSummary, PmSlaDayPoint } from "@/services/pmWorkspaceService";
import { PmSlaPill } from "./PmSlaPill";
import { usePmSla } from "./usePmSla";

const SLA_HEADLINES: Record<PmSlaState, string> = {
  breached: "SLA breached",
  near_sla: "Near SLA",
  healthy: "Healthy",
  unavailable: "SLA unavailable",
};

interface PmSlaChartCardProps {
  manager: PmLineManagerSummary;
}

function formatAxisDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

export const PmSlaChartCard: React.FC<PmSlaChartCardProps> = ({ manager }) => {
  const series: PmSlaDayPoint[] = useMemo(() => manager.sla_series_30d ?? [], [manager]);
  const threshold = manager.sla_threshold ?? 5;
  const { slaById, isLoading: slaLoading } = usePmSla();
  const sla = slaById.get(manager.id);
  const slaStatus = pmSlaStateOf(sla);
  // Days the queue was over its limit: a queue figure, not an SLA one.
  const daysOverLimit = series.filter((point) => point.breached).length;
  const oldestPending = manager.oldest_team_pending_days ?? null;
  const avgDecisionHours = manager.avg_decision_hours_30d ?? null;

  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const maxCount = useMemo(() => {
    const peak = series.reduce((acc, pt) => Math.max(acc, pt.pending_count), 0);
    return Math.max(threshold + 2, peak + 1, 6);
  }, [series, threshold]);

  const activePoint =
    hoveredIdx !== null && series[hoveredIdx]
      ? series[hoveredIdx]
      : series.length > 0
        ? series[series.length - 1]
        : null;

  const thresholdPct = Math.min(100, Math.max(0, (threshold / maxCount) * 100));
  const labelIndices = useMemo(() => {
    if (series.length <= 5) return series.map((_, i) => i);
    return [0, 7, 14, 21, series.length - 1];
  }, [series]);

  return (
    <section
      aria-label="Team approvals — last 30 days"
      className="border-border bg-card overflow-hidden rounded-xl border shadow-xs"
    >
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_240px]">
        <div className="p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-foreground text-sm font-semibold">
                  Team approvals — last 30 days
                </h2>
                <PmSlaPill
                  status={slaStatus}
                  label={SLA_HEADLINES[slaStatus]}
                  loading={slaLoading}
                />
              </div>
              <p className="text-muted-foreground mt-0.5 text-xs">
                Daily queue of pending team requests (queue limit: {threshold})
              </p>
            </div>
            {activePoint && (
              <div className="border-border bg-muted/40 flex items-center gap-2 rounded-md border px-2.5 py-1 font-mono text-xs tabular-nums">
                <span className="text-muted-foreground">{formatAxisDate(activePoint.date)}</span>
                <span className="text-foreground font-semibold">
                  {activePoint.pending_count} pending
                </span>
                {activePoint.breached && (
                  <span className="text-tone-warning-text font-medium">Over limit</span>
                )}
              </div>
            )}
          </div>

          <div className="relative mt-5 flex h-32 items-end gap-[3px] pl-6">
            {/* Y-axis ticks */}
            <div
              aria-hidden="true"
              className="text-muted-foreground pointer-events-none absolute top-0 bottom-0 left-0 font-mono text-xs tabular-nums"
            >
              {[...new Set([maxCount, threshold, 0])].map((tick) => (
                <span
                  key={tick}
                  className="absolute left-0 translate-y-1/2 leading-none"
                  style={{ bottom: `${(tick / maxCount) * 100}%` }}
                >
                  {tick}
                </span>
              ))}
            </div>

            {/* Dashed queue limit line */}
            <div
              aria-hidden="true"
              className="border-muted-foreground/50 pointer-events-none absolute right-0 left-6 border-t border-dashed"
              style={{ bottom: `${thresholdPct}%` }}
            />

            <p className="sr-only">
              Last {series.length} days summary: {daysOverLimit} day
              {daysOverLimit === 1 ? "" : "s"} over the queue limit of {threshold} pending requests.
            </p>
            {series.length === 0 ? (
              <div className="text-muted-foreground flex h-full w-full items-center justify-center text-xs">
                No queue history available yet.
              </div>
            ) : (
              series.map((point, idx) => {
                const heightPct =
                  point.pending_count > 0
                    ? Math.max(6, Math.min(100, (point.pending_count / maxCount) * 100))
                    : 2;
                return (
                  <div
                    key={point.date}
                    aria-hidden="true"
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                    className="group flex h-full flex-1 items-end rounded-t-sm"
                  >
                    <span
                      className={cn(
                        "block w-full rounded-t-[2px] transition-opacity",
                        point.breached
                          ? "bg-tone-warning-text"
                          : point.pending_count > 0
                            ? "bg-muted-foreground/55 group-hover:bg-primary"
                            : "bg-border/70"
                      )}
                      style={{ height: `${heightPct}%` }}
                    />
                  </div>
                );
              })
            )}
          </div>

          {series.length > 0 && (
            <div
              aria-hidden="true"
              className="text-muted-foreground mt-1.5 flex justify-between pl-6 font-mono text-xs tabular-nums"
            >
              {labelIndices.map((idx) => (
                <span key={series[idx].date}>{formatAxisDate(series[idx].date)}</span>
              ))}
            </div>
          )}

          <div className="text-muted-foreground mt-3 flex flex-wrap items-center gap-4 text-xs">
            <span className="inline-flex items-center gap-1.5">
              <span className="bg-muted-foreground/55 inline-block h-2 w-2 rounded-[2px]" />
              Queue
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="border-muted-foreground/70 inline-block w-3 border-t border-dashed" />
              Queue limit ({threshold})
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="bg-tone-warning-text inline-block h-2 w-2 rounded-[2px]" />
              Over queue limit
            </span>
          </div>
        </div>

        <aside className="border-border divide-border divide-y border-t lg:border-t-0 lg:border-l">
          <div className="p-4">
            <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              SLA breaches (30d)
            </p>
            <p className="mt-1 font-mono tabular-nums">
              {slaStatus === "unavailable" ? (
                <span className="text-muted-foreground text-sm">
                  {slaLoading ? "Loading…" : "Unavailable"}
                </span>
              ) : (
                <span
                  className={cn(
                    "text-xl font-semibold",
                    sla!.breaches > 0 ? "text-tone-danger-text" : "text-foreground"
                  )}
                >
                  {sla!.breaches}
                </span>
              )}
            </p>
          </div>
          <div className="p-4">
            <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
              <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Oldest pending
            </p>
            <p className="mt-1 font-mono tabular-nums">
              {oldestPending === null ? (
                <span className="text-muted-foreground text-sm">None</span>
              ) : (
                <>
                  <span
                    className={cn(
                      "text-xl font-semibold",
                      oldestPending >= 5
                        ? "text-tone-danger-text"
                        : oldestPending >= 3
                          ? "text-tone-warning-text"
                          : "text-foreground"
                    )}
                  >
                    {oldestPending}d
                  </span>
                  <span className="text-muted-foreground ml-1 text-xs">open</span>
                </>
              )}
            </p>
          </div>
          <div className="p-4">
            <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
              <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Avg decision time
            </p>
            <p className="mt-1 font-mono tabular-nums">
              {avgDecisionHours === null ? (
                <span className="text-muted-foreground text-sm">Unavailable</span>
              ) : (
                <>
                  <span
                    className={cn(
                      "text-xl font-semibold",
                      avgDecisionHours >= 48
                        ? "text-tone-danger-text"
                        : avgDecisionHours >= 24
                          ? "text-tone-warning-text"
                          : "text-foreground"
                    )}
                  >
                    {avgDecisionHours}h
                  </span>
                  <span className="text-muted-foreground ml-1 text-xs">avg</span>
                </>
              )}
            </p>
          </div>
        </aside>
      </div>
    </section>
  );
};

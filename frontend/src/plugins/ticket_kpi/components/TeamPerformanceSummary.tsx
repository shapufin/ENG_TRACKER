import { CheckCircle, Clock, Ticket, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { GlassCard } from "@/components/ui/GlassCard";
import { toneFillClass, toneTextClass } from "@/components/ui/tone";
import { cn } from "@/lib/utils";
import { SLA_WATCH_PCT, slaTone } from "../utils/slaTone";
import { KPICard } from "./KPICard";

interface TeamStats {
  total: number;
  members: number;
  avgRes: number | null;
  sla: number | null;
}

export function TeamPerformanceKpis({
  stats,
  period,
  closed,
  memberCount,
  breached,
  deltaPct,
  p50,
  p90,
  onShowWithData,
  onShowLowSla,
}: {
  stats: TeamStats;
  period: "month" | "year";
  closed?: number;
  memberCount?: number;
  breached?: number;
  deltaPct?: number | null;
  p50?: number | null;
  p90?: number | null;
  onShowWithData?: () => void;
  onShowLowSla?: () => void;
}) {
  const periodLabel = period === "month" ? "This month" : "Full year";
  const delta =
    deltaPct == null ? null : `${deltaPct > 0 ? "+" : ""}${Math.round(deltaPct)}% vs last month`;
  const metrics = [
    {
      title: "Total Tickets",
      value: stats.total,
      subtitle: closed == null ? periodLabel : `${closed} closed · ${periodLabel.toLowerCase()}`,
      note: delta,
      icon: Ticket,
    },
    {
      title: "Members with Data",
      value: memberCount ? `${stats.members} / ${memberCount}` : stats.members,
      subtitle: periodLabel,
      icon: Users,
      coverage: memberCount ? Math.min(1, stats.members / memberCount) : undefined,
      action: onShowWithData && { label: "Show members with data", run: onShowWithData },
    },
    {
      title: "Avg Resolution",
      value: stats.avgRes == null ? "N/A" : `${stats.avgRes}h`,
      subtitle: "Per ticket",
      note: p50 != null && p90 != null ? `P50 ${p50}h · P90 ${p90}h` : null,
      icon: Clock,
    },
    {
      title: "SLA Compliance",
      value: stats.sla == null ? "N/A" : `${stats.sla}%`,
      subtitle: breached == null ? "Team average" : `Team average · ${breached} breached`,
      icon: CheckCircle,
      action: onShowLowSla && {
        label: `Show members with SLA below ${SLA_WATCH_PCT}%`,
        run: onShowLowSla,
      },
    },
  ];

  return (
    <GlassCard className="@container" animateOnMount={false}>
      <div className="bg-border grid grid-cols-1 gap-px @sm:grid-cols-2 @4xl:grid-cols-4">
        {metrics.map(({ note, coverage, action, ...metric }) => (
          <div key={metric.title} className="bg-card relative min-w-0 p-4">
            <KPICard {...metric} embedded />
            {note && <p className="text-muted-foreground mt-1 text-xs tabular-nums">{note}</p>}
            {coverage !== undefined && (
              <div className="bg-muted mt-2 h-1.5 overflow-hidden rounded-full" aria-hidden="true">
                <div
                  className={cn("h-full origin-left rounded-full", toneFillClass.info)}
                  style={{ transform: `scaleX(${coverage})` }}
                />
              </div>
            )}
            {action && (
              <button
                type="button"
                aria-label={action.label}
                title={action.label}
                onClick={action.run}
                className="hover:bg-primary/5 focus-visible:ring-ring/60 absolute inset-0 cursor-pointer transition-colors focus-visible:ring-2 focus-visible:outline-hidden focus-visible:ring-inset"
              />
            )}
          </div>
        ))}
      </div>
    </GlassCard>
  );
}

interface Standing {
  user_id: number;
  name: string;
  total_tickets: number;
  avg_resolution_hours?: number | null;
  sla_compliance_pct?: number | null;
}

export function TeamSlaStandings<T extends Standing>({
  members,
  onMemberClick,
}: {
  members: readonly T[];
  onMemberClick?: (member: T) => void;
}) {
  const measured = members.flatMap((member) => {
    const sla = member.sla_compliance_pct;
    return typeof sla === "number" && Number.isFinite(sla) ? [{ member, sla }] : [];
  });
  const ranked = [...measured]
    .sort((a, b) => b.sla - a.sla || a.member.user_id - b.member.user_id)
    .slice(0, 5);
  const bands: Array<{ tone: ReturnType<typeof slaTone>; label: string }> = [
    { tone: "success", label: "at 100%" },
    { tone: "warning", label: `at ${SLA_WATCH_PCT}–99%` },
    { tone: "danger", label: `below ${SLA_WATCH_PCT}%` },
  ];

  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle>SLA Standings</CardTitle>
      </CardHeader>
      <CardContent>
        {measured.length > 0 && (
          <ul
            aria-label="Members by SLA band"
            className="text-muted-foreground border-border mb-1 flex flex-wrap gap-x-3 border-b pb-2 text-xs tabular-nums"
          >
            {bands.map(({ tone, label }) => (
              <li key={tone}>
                <strong className={cn("font-semibold", toneTextClass[tone])}>
                  {measured.filter(({ sla }) => slaTone(sla) === tone).length}
                </strong>{" "}
                {label}
              </li>
            ))}
          </ul>
        )}
        {ranked.length > 0 ? (
          <ol aria-label="Highest SLA" className="divide-border divide-y">
            {ranked.map(({ member, sla }) => {
              const tone = slaTone(sla);
              const summary = (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="block break-words">{member.name}</span>
                    <span className="text-muted-foreground block text-xs tabular-nums">
                      {member.total_tickets} tickets
                      {member.avg_resolution_hours != null && ` · ${member.avg_resolution_hours}h`}
                    </span>
                  </span>
                  <span className={cn("shrink-0 font-semibold tabular-nums", toneTextClass[tone])}>
                    {sla}%
                  </span>
                </>
              );
              return (
                <li key={member.user_id}>
                  {onMemberClick ? (
                    <Button
                      type="button"
                      variant="ghost"
                      className="h-auto min-h-11 w-full justify-between gap-2 px-2 py-2 text-left whitespace-normal"
                      aria-label={`View profile for ${member.name}, SLA ${sla}%`}
                      onClick={() => onMemberClick(member)}
                    >
                      {summary}
                    </Button>
                  ) : (
                    <div className="flex items-center justify-between gap-2 px-2 py-2 text-sm">
                      {summary}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="text-muted-foreground text-sm">No member SLA data for this period.</p>
        )}
      </CardContent>
    </Card>
  );
}

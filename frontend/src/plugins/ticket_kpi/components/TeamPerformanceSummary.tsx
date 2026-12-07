import { CheckCircle, Clock, Ticket, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { GlassCard } from "@/components/ui/GlassCard";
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
}: {
  stats: TeamStats;
  period: "month" | "year";
}) {
  const periodLabel = period === "month" ? "This month" : "Full year";
  const metrics = [
    { title: "Total Tickets", value: stats.total, subtitle: periodLabel, icon: Ticket },
    { title: "Members with Data", value: stats.members, subtitle: periodLabel, icon: Users },
    {
      title: "Avg Resolution",
      value: stats.avgRes == null ? "N/A" : `${stats.avgRes}h`,
      subtitle: "Per ticket",
      icon: Clock,
    },
    {
      title: "SLA Compliance",
      value: stats.sla == null ? "N/A" : `${stats.sla}%`,
      subtitle: "Team average",
      icon: CheckCircle,
    },
  ];

  return (
    <GlassCard className="@container" animateOnMount={false}>
      <div className="bg-border grid grid-cols-1 gap-px @sm:grid-cols-2 @4xl:grid-cols-4">
        {metrics.map((metric) => (
          <div key={metric.title} className="bg-card min-w-0 p-4">
            <KPICard {...metric} embedded />
          </div>
        ))}
      </div>
    </GlassCard>
  );
}

interface Standing {
  user_id: number;
  name: string;
  sla_compliance_pct?: number | null;
}

export function TeamSlaStandings<T extends Standing>({
  members,
  onMemberClick,
}: {
  members: readonly T[];
  onMemberClick?: (member: T) => void;
}) {
  const ranked = members
    .flatMap((member) => {
      const sla = member.sla_compliance_pct;
      return typeof sla === "number" && Number.isFinite(sla) ? [{ member, sla }] : [];
    })
    .sort((a, b) => b.sla - a.sla || a.member.user_id - b.member.user_id)
    .slice(0, 5);

  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle>SLA Standings</CardTitle>
      </CardHeader>
      <CardContent>
        {ranked.length > 0 ? (
          <ol className="divide-border divide-y">
            {ranked.map(({ member, sla }) => {
              const summary = (
                <>
                  <span className="min-w-0 break-words">{member.name}</span>
                  <span className="shrink-0 font-semibold tabular-nums">{sla}%</span>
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

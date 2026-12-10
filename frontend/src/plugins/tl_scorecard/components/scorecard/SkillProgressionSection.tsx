import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { GlassCard } from "@/components/ui/GlassCard";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { usePlugins } from "@/context/PluginContext";
import { currentBusinessDateISO } from "@/lib/date-format-utils";
import { useScorecardDirectReports } from "../../hooks/useScorecardDirectReports";
import { trailingScorecardMonths } from "../../lib/reportingPeriod";
import { tlScorecardService } from "../../services/tlScorecardService";
import { ScorecardTrendPlot } from "./ScorecardTrendPlot";

export function SkillProgressionSection({ month }: { month: string }) {
  const { activePlugins } = usePlugins();
  if (!activePlugins.some(({ name }) => name === "skills")) return null;

  return <TeamSkillProgression month={month} />;
}

function TeamSkillProgression({ month }: { month: string }) {
  const roster = useScorecardDirectReports();
  const memberIds = roster.data?.map(({ user }) => user.id).sort((a, b) => a - b) ?? [];
  const months = trailingScorecardMonths(month);
  const dateFrom = months[0];
  const year = Number(month.slice(0, 4));
  const monthNumber = Number(month.slice(5, 7));
  const dateTo = new Date(Date.UTC(year, monthNumber, 0)).toISOString().slice(0, 10);
  const history = useQuery({
    queryKey: ["tl-scorecard", "skill-progression", memberIds, dateFrom, dateTo],
    queryFn: () => tlScorecardService.getTeamSkillRatingChanges(memberIds, dateFrom, dateTo),
    enabled: memberIds.length > 0,
  });
  const improvedByMonth = new Map<string, number>();
  for (const row of history.data ?? []) {
    if (row.old_level === null || row.new_level === null || row.new_level <= row.old_level)
      continue;
    const key = currentBusinessDateISO(new Date(row.changed_at)).slice(0, 7);
    improvedByMonth.set(key, (improvedByMonth.get(key) ?? 0) + 1);
  }
  const points = months.map((period) => ({
    month: period,
    value: improvedByMonth.get(period.slice(0, 7)) ?? 0,
  }));

  return (
    <section aria-labelledby="tl-skill-progression">
      <GlassCard animateOnMount={false} className="min-w-0">
        <h2
          id="tl-skill-progression"
          className="bg-muted/40 border-border border-b px-4 py-3 text-sm font-semibold"
        >
          Skill Progression
        </h2>
        <div className="p-4">
          {roster.isError ? (
            <ErrorCard title="Could not load the team roster" onRetry={roster.refetch} />
          ) : history.isError ? (
            <ErrorCard title="Could not load skill history" onRetry={history.refetch} />
          ) : roster.isLoading || history.isLoading ? (
            <p role="status" className="text-muted-foreground text-sm">
              Loading skill history…
            </p>
          ) : improvedByMonth.size > 0 ? (
            <ScorecardTrendPlot
              label="Monthly skill rating increases"
              points={points}
              maximum={Math.max(1, ...points.map(({ value }) => value))}
            />
          ) : (
            <p className="text-muted-foreground text-sm">
              No skill rating increases for direct reports in this six-month period.
            </p>
          )}
          <Link
            to="/skills/team"
            className="text-primary mt-3 inline-flex min-h-6 items-center text-xs font-medium hover:underline"
          >
            View Team Skills →
          </Link>
        </div>
      </GlassCard>
    </section>
  );
}

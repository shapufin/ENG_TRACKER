/** Live Skills readiness on the Line Manager scorecard. Never exported or frozen. */
import { GlassCard } from "@/components/ui/GlassCard";
import { TeamReadinessPanel } from "./TeamReadinessPanel";

export interface ScorecardSkillsPanelProps {
  /** The scorecard's month, `YYYY-MM-01`. */
  selectedMonth: string;
  /** The current business month, `YYYY-MM`. */
  currentBusinessMonth: string;
}

export function ScorecardSkillsPanel({
  selectedMonth,
  currentBusinessMonth,
}: ScorecardSkillsPanelProps) {
  // Readiness keeps no history, so another month has nothing honest to show.
  if (selectedMonth.slice(0, 7) !== currentBusinessMonth) {
    return (
      <GlassCard className="space-y-1 p-4">
        <h2 className="text-lg font-semibold">Bench readiness</h2>
        <p className="text-muted-foreground text-sm">Not recorded for this month</p>
      </GlassCard>
    );
  }
  return <TeamReadinessPanel scope="scorecard" />;
}

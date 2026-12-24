/** Team page KPI summary cards: proficiency, highest-rated category, gaps, coverage. */

import React from "react";
import { AlertTriangle, Gauge, ListChecks, Trophy } from "lucide-react";
import { StatCard } from "@/components/ui/StatCard";
import { cn } from "@/lib/utils";
import type { SkillCoverage } from "../types/skills";
import {
  computeCriticalGap,
  computeStrongestDomain,
  computeTeamProficiency,
  computeVerificationRate,
  type GapKpi,
  type TeamProficiencyKpi,
  type VerificationKpi,
} from "../utils/skillKpis";
import { avgTone, categoryAccent } from "../utils/categoryAccents";
import { useSkillLevelLabels } from "../hooks/useSkillsQueries";
import { toneTextClass } from "@/components/ui/tone";

interface SkillsKpiCardsProps {
  coverage: SkillCoverage[];
  gaps: SkillCoverage[];
  memberCount: number;
  /** Active category filter, if any — the coverage payload is narrowed to it. */
  categoryName?: string;
}

/** Thin semantic progress bar (decorative — the value text carries meaning). */
const MiniBar: React.FC<{ pct: number; fillClass: string }> = ({ pct, fillClass }) => (
  <div
    className="bg-muted h-1.5 w-full overflow-hidden rounded-full"
    data-testid="kpi-mini-bar"
    aria-hidden="true"
  >
    <div
      className={cn("h-full rounded-full transition-[width] duration-300 ease-out", fillClass)}
      style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
    />
  </div>
);

const ProficiencyCard: React.FC<{ kpi: TeamProficiencyKpi | null }> = ({ kpi }) =>
  kpi ? (
    <StatCard
      label="Team average proficiency"
      icon={Gauge}
      value={<span className="font-mono">{`${kpi.avg}/5`}</span>}
      valueColorClass={avgTone(kpi.avg)}
      trend={
        <span className="block">
          <span className="font-mono tabular-nums">{`${kpi.label} · ${kpi.ratedCells} ${kpi.ratedCells === 1 ? "rating" : "ratings"}`}</span>
          <MiniBar pct={kpi.pct} fillClass="bg-tone-warning-text/70" />
        </span>
      }
    />
  ) : null;

const DomainCard: React.FC<{
  name: string;
  avg: number;
  pct: number;
  ratedCells: number;
}> = ({ name, avg, pct, ratedCells }) => {
  const accent = categoryAccent(name);
  return (
    <StatCard
      label="Highest-rated category"
      icon={Trophy}
      value={
        <span className="truncate font-mono text-xl" title={name}>
          {name}
        </span>
      }
      valueColorClass={accent.text}
      trend={
        <span className="block">
          <span className="font-mono tabular-nums">{`${avg}/5 · ${ratedCells} ${ratedCells === 1 ? "rating" : "ratings"}`}</span>
          <MiniBar pct={pct} fillClass="bg-tone-info-text/70" />
        </span>
      }
    />
  );
};

const GapCard: React.FC<{ kpi: GapKpi | null }> = ({ kpi }) =>
  kpi ? (
    <StatCard
      label="Lowest-rated skill below threshold"
      icon={AlertTriangle}
      value={
        <span className="truncate font-mono text-xl" title={kpi.skillName}>
          {kpi.skillName}
        </span>
      }
      valueColorClass={toneTextClass.danger}
      trend={
        <span className="block font-mono tabular-nums">
          {kpi.teamSize != null
            ? `${kpi.ratedCount} / ${kpi.teamSize} rated`
            : `${kpi.ratedCount} rated`}
          {kpi.teamSize != null && (
            <MiniBar
              pct={(kpi.ratedCount / kpi.teamSize) * 100}
              fillClass="bg-tone-danger-text/70"
            />
          )}
        </span>
      }
    />
  ) : null;

const VerificationCard: React.FC<{ kpi: VerificationKpi | null }> = ({ kpi }) =>
  kpi ? (
    <StatCard
      label="Rating coverage"
      icon={ListChecks}
      value={<span className="font-mono">{`${kpi.pct}%`}</span>}
      // Coverage is a count, not a pass/fail verdict: a neutral tone keeps a
      // partly rated matrix from looking like a success (or a failure).
      valueColorClass={toneTextClass.neutral}
      trend={
        <span className="block font-mono tabular-nums">
          {kpi.rated} / {kpi.total} ratings
          <MiniBar pct={kpi.pct} fillClass="bg-tone-neutral-text/70" />
        </span>
      }
    />
  ) : null;

export const SkillsKpiCards: React.FC<SkillsKpiCardsProps> = ({
  coverage,
  gaps,
  memberCount,
  categoryName,
}) => {
  const { data: levelLabels } = useSkillLevelLabels();
  const proficiency = computeTeamProficiency(coverage, levelLabels);
  const domain = computeStrongestDomain(coverage);
  const gap = computeCriticalGap(gaps, memberCount);
  const verification = computeVerificationRate(coverage, memberCount);

  if (!proficiency && !domain && !gap && !verification) return null;

  const scopeLabel = categoryName ? `${categoryName} category` : "All eligible members";
  const memberLabel = `${memberCount} ${memberCount === 1 ? "member" : "members"}`;
  const skillLabel = `${coverage.length} ${coverage.length === 1 ? "skill" : "skills"}`;

  return (
    <div>
      {/* The summaries share one cohort: every eligible member, and every skill
          in the active category. Matrix search/level/leader filters and
          pagination never move these denominators, but the category selector
          narrows which skills are counted — so the caption names it. */}
      <p className="text-muted-foreground text-xs">
        {memberCount > 0 ? `${scopeLabel} · ${memberLabel} × ${skillLabel}` : scopeLabel}
      </p>
      <div className="mt-2 grid grid-cols-2 gap-3 xl:grid-cols-4 xl:gap-4 max-xl:[&>*:last-child:nth-child(odd)]:col-span-2">
        <ProficiencyCard kpi={proficiency} />
        {domain && <DomainCard {...domain} />}
        <GapCard kpi={gap} />
        <VerificationCard kpi={verification} />
      </div>
    </div>
  );
};

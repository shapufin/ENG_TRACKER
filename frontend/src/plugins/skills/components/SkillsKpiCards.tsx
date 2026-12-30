/** Team page KPI summary cards: proficiency, highest-rated category, gaps, coverage. */

import React from "react";
import { KpiStrip, type KpiStripItem } from "@/components/ui/KpiStrip";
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
  <span
    className="bg-muted mt-1 block h-1.5 w-full overflow-hidden rounded-full"
    data-testid="kpi-mini-bar"
    aria-hidden="true"
  >
    <span
      className={cn(
        "block h-full rounded-full transition-[width] duration-300 ease-out",
        fillClass
      )}
      style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
    />
  </span>
);

/** A figure that is a name, not a number: smaller, and cut with a tooltip. */
const nameValue = (name: string, tone: string) => (
  <span className={cn("block max-w-full truncate text-xl", tone)} title={name}>
    {name}
  </span>
);

const proficiencyItem = (kpi: TeamProficiencyKpi): KpiStripItem => ({
  id: "proficiency",
  label: "Team average proficiency",
  value: <span className={avgTone(kpi.avg)}>{`${kpi.avg}/5`}</span>,
  subtext: (
    <span className="block">
      <span className="font-mono tabular-nums">{`${kpi.label} · ${kpi.ratedCells} ${kpi.ratedCells === 1 ? "rating" : "ratings"}`}</span>
      <MiniBar pct={kpi.pct} fillClass="bg-tone-warning-text/70" />
    </span>
  ),
});

const domainItem = ({
  name,
  avg,
  pct,
  ratedCells,
}: {
  name: string;
  avg: number;
  pct: number;
  ratedCells: number;
}): KpiStripItem => ({
  id: "domain",
  label: "Highest-rated category",
  value: nameValue(name, categoryAccent(name).text),
  subtext: (
    <span className="block">
      <span className="font-mono tabular-nums">{`${avg}/5 · ${ratedCells} ${ratedCells === 1 ? "rating" : "ratings"}`}</span>
      <MiniBar pct={pct} fillClass="bg-tone-info-text/70" />
    </span>
  ),
});

const gapItem = (kpi: GapKpi): KpiStripItem => ({
  id: "gap",
  label: "Lowest-rated skill below threshold",
  value: nameValue(kpi.skillName, toneTextClass.danger),
  subtext: (
    <span className="block font-mono tabular-nums">
      {kpi.teamSize != null
        ? `${kpi.ratedCount} / ${kpi.teamSize} rated`
        : `${kpi.ratedCount} rated`}
      {kpi.teamSize != null && (
        <MiniBar pct={(kpi.ratedCount / kpi.teamSize) * 100} fillClass="bg-tone-danger-text/70" />
      )}
    </span>
  ),
});

const coverageItem = (kpi: VerificationKpi): KpiStripItem => ({
  id: "coverage",
  label: "Rating coverage",
  // Coverage is a count, not a pass/fail verdict: a neutral tone keeps a
  // partly rated matrix from looking like a success (or a failure).
  value: (
    <span className={toneTextClass.neutral}>
      <span>{`${kpi.pct}%`}</span>
    </span>
  ),
  subtext: (
    <span className="block font-mono tabular-nums">
      {kpi.rated} / {kpi.total} ratings
      <MiniBar pct={kpi.pct} fillClass="bg-tone-neutral-text/70" />
    </span>
  ),
});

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
      <KpiStrip
        ariaLabel="Skill summary"
        phoneColumns={2}
        className="mt-2"
        items={[
          proficiency && proficiencyItem(proficiency),
          domain && domainItem(domain),
          gap && gapItem(gap),
          verification && coverageItem(verification),
        ].filter((item): item is KpiStripItem => Boolean(item))}
      />
    </div>
  );
};

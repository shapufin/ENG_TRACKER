/** Pure selectors computing Team page KPI card values from fetched data. */

import type { SkillCoverage, SkillLevelLabels } from "../types/skills";
import { resolveLevelLabel } from "./proficiencyLevels";

export interface TeamProficiencyKpi {
  /** Cell-weighted mean level across rated skills, 1 decimal (e.g. 3.4). */
  avg: number;
  /** Nearest integer level label (e.g. "Proficient"). */
  label: string;
  /** avg / 5 as a 0-100 percentage for the progress bar. */
  pct: number;
  /** Rated cells the mean was weighted over — the card's explicit denominator. */
  ratedCells: number;
}

export interface DomainKpi {
  name: string;
  avg: number;
  pct: number;
  /** Rated cells behind the category mean — the card's explicit denominator. */
  ratedCells: number;
}

export interface GapKpi {
  skillName: string;
  ratedCount: number;
  /**
   * Eligible-member cohort, or null when it is unknown (still loading) or
   * narrower than the raters — a denominator the card cannot trust.
   */
  teamSize: number | null;
}

export interface VerificationKpi {
  rated: number;
  total: number;
  pct: number;
}

const round1 = (n: number): number => Math.round(n * 10) / 10;

const nearestLevelLabel = (avg: number, labels?: SkillLevelLabels): string =>
  resolveLevelLabel(Math.min(5, Math.max(1, Math.round(avg))), labels);

/**
 * Team mean proficiency: cell-weighted mean of per-skill avg_level over skills
 * with at least one rating. This is a proficiency average, not seniority — the
 * number says how strong the team is on the skills it has rated, not how
 * senior its people are.
 *
 * ``labels`` carries the admin-renamed level names; omit it and the card falls
 * back to the built-in defaults.
 */
export const computeTeamProficiency = (
  coverage: SkillCoverage[],
  labels?: SkillLevelLabels
): TeamProficiencyKpi | null => {
  const rated = coverage.filter((c) => c.team_count > 0);
  if (rated.length === 0) return null;
  const totalRatings = rated.reduce((sum, c) => sum + c.team_count, 0);
  const weighted = rated.reduce((sum, c) => sum + c.avg_level * c.team_count, 0);
  const avg = round1(weighted / totalRatings);
  return {
    avg,
    label: nearestLevelLabel(avg, labels),
    pct: Math.round((avg / 5) * 100),
    ratedCells: totalRatings,
  };
};

/**
 * Category with the highest mean level (ties broken A-Z by name).
 *
 * Skills are weighted by their rated cells, so the category mean is the exact
 * level sum / rated-cell count rather than a mean of per-skill means (which
 * gave a skill rated by one person the same vote as one rated by fifty).
 * ``avg_level`` arrives rounded to two decimals; multiplying it back by the
 * rated-cell count and rounding recovers the integer level sum. Ranking uses
 * that precise fraction — the one-decimal value is display-only, so two
 * categories that both round to 3.5 never swap order by accident. The
 * server-side catalog summary replaces this rollup in a later phase.
 */
export const computeStrongestDomain = (coverage: SkillCoverage[]): DomainKpi | null => {
  const byCategory = new Map<string, { levelSum: number; cells: number }>();
  for (const c of coverage) {
    if (c.team_count === 0) continue;
    const entry = byCategory.get(c.category_name) ?? { levelSum: 0, cells: 0 };
    entry.levelSum += Math.round(c.avg_level * c.team_count);
    entry.cells += c.team_count;
    byCategory.set(c.category_name, entry);
  }
  if (byCategory.size === 0) return null;
  const ranked = [...byCategory.entries()]
    .map(([name, { levelSum, cells }]) => ({
      name,
      exact: levelSum / cells,
      ratedCells: cells,
    }))
    .sort((a, b) => b.exact - a.exact || a.name.localeCompare(b.name));
  const best = ranked[0];
  const avg = round1(best.exact);
  return {
    name: best.name,
    avg,
    pct: Math.round((avg / 5) * 100),
    ratedCells: best.ratedCells,
  };
};

/**
 * Worst gap (lowest avg) from the gap report, with rated/team-size context.
 *
 * ``teamSize`` is withheld when the eligible-member cohort is unknown (empty
 * or still loading) or narrower than the raters: clamping such a cohort up to
 * the rated count would publish a believable full bar from a denominator we
 * do not actually have.
 */
export const computeCriticalGap = (gaps: SkillCoverage[], memberCount: number): GapKpi | null => {
  const worst = gaps.find((g) => g.team_count > 0);
  if (!worst) return null;
  return {
    skillName: worst.skill_name,
    ratedCount: worst.team_count,
    teamSize: memberCount >= worst.team_count ? memberCount : null,
  };
};

/**
 * Share of possible (member × skill) ratings that exist.
 *
 * ``memberCount`` must be the eligible-member cohort behind ``coverage`` — the
 * same cohort the coverage payload counts raters from. A rating column can
 * never be wider than the eligible members, so a smaller ``memberCount`` means
 * the two requests describe different cohorts (typically one is still
 * loading). The figure is withheld in that case instead of publishing a
 * ratio above 100% or hiding the mismatch behind a clamped denominator.
 */
export const computeVerificationRate = (
  coverage: SkillCoverage[],
  memberCount: number
): VerificationKpi | null => {
  if (memberCount <= 0 || coverage.length === 0) return null;
  const widestColumn = coverage.reduce((max, c) => Math.max(max, c.team_count), 0);
  if (widestColumn > memberCount) return null;
  const rated = coverage.reduce((sum, c) => sum + c.team_count, 0);
  const total = memberCount * coverage.length;
  return { rated, total, pct: Math.round((rated / total) * 100) };
};

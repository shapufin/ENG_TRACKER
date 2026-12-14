import { describe, expect, it } from "vitest";
import type { SkillCoverage, SkillLevelLabels } from "../types/skills";
import {
  computeCriticalGap,
  computeStrongestDomain,
  computeTeamProficiency,
  computeVerificationRate,
} from "./skillKpis";

const cov = (
  skill_id: number,
  skill_name: string,
  category_name: string,
  team_count: number,
  avg_level: number
): SkillCoverage => ({ skill_id, skill_name, category_name, team_count, avg_level });

describe("computeTeamProficiency", () => {
  it("computes the rating-weighted mean across skills", () => {
    const kpi = computeTeamProficiency([cov(1, "A", "Cat", 3, 4.0), cov(2, "B", "Cat", 1, 2.0)]);
    expect(kpi).not.toBeNull();
    expect(kpi!.avg).toBe(3.5);
    expect(kpi!.pct).toBe(70);
  });

  it("reports the rated cells it averaged over, so the card can show its denominator", () => {
    const kpi = computeTeamProficiency([cov(1, "A", "Cat", 3, 4.0), cov(2, "B", "Cat", 1, 2.0)]);
    expect(kpi!.ratedCells).toBe(4);
  });

  it("maps the average to the nearest level label", () => {
    expect(computeTeamProficiency([cov(1, "A", "Cat", 2, 3.4)])!.label).toBe("Proficient");
    expect(computeTeamProficiency([cov(1, "A", "Cat", 2, 4.6)])!.label).toBe("Mastery");
  });

  it("honours admin-renamed level labels", () => {
    // Renaming L3 in the Skills level settings must reach the KPI card too —
    // it used to carry its own hardcoded label map.
    const labels = {
      level_1_label: "Basic",
      level_2_label: "",
      level_3_label: "Solid",
      level_4_label: "",
      level_5_label: "",
    } as SkillLevelLabels;
    expect(computeTeamProficiency([cov(1, "A", "Cat", 2, 3.4)], labels)!.label).toBe("Solid");
    // A blank custom name falls back to the default, never renders empty.
    expect(computeTeamProficiency([cov(1, "A", "Cat", 2, 4.6)], labels)!.label).toBe("Mastery");
  });

  it("returns null when nothing is rated", () => {
    expect(computeTeamProficiency([cov(1, "A", "Cat", 0, 0)])).toBeNull();
    expect(computeTeamProficiency([])).toBeNull();
  });
});

describe("computeStrongestDomain", () => {
  it("returns the category with the highest mean avg_level", () => {
    const kpi = computeStrongestDomain([
      cov(1, "A", "Backend", 2, 3.0),
      cov(2, "B", "Backend", 2, 4.0),
      cov(3, "C", "Infra", 2, 4.5),
    ]);
    expect(kpi!.name).toBe("Infra");
    expect(kpi!.avg).toBe(4.5);
    expect(kpi!.pct).toBe(90);
  });

  it("weights every skill by its rated cells instead of giving each skill one vote", () => {
    // The old mean-of-means gave the one-rater skill the same weight as the
    // 99-rater skill and reported 4.0. The category mean is the exact
    // level_sum / rated_cell_count: (5 + 3 × 99) / 100 = 3.02.
    const kpi = computeStrongestDomain([
      cov(1, "A", "Backend", 1, 5.0),
      cov(2, "B", "Backend", 99, 3.0),
    ]);
    expect(kpi!.avg).toBe(3.0);
    expect(kpi!.ratedCells).toBe(100);
  });

  it("lets a widely rated category outrank one carried by a single high rater", () => {
    // Mean-of-means ranks X at (5 + 1) / 2 = 3.0 and picks it over Y at 2.5.
    // Weighted, X is 105 / 101 = 1.0, so Y wins — the rating volume decides.
    const kpi = computeStrongestDomain([
      cov(1, "Elite", "X", 1, 5.0),
      cov(2, "Common", "X", 100, 1.0),
      cov(3, "Steady", "Y", 1, 2.5),
    ]);
    expect(kpi!.name).toBe("Y");
  });

  it("breaks ties alphabetically", () => {
    const kpi = computeStrongestDomain([cov(1, "A", "Zeta", 1, 4.0), cov(2, "B", "Alpha", 1, 4.0)]);
    expect(kpi!.name).toBe("Alpha");
  });

  it("ranks by the exact fraction, not the one-decimal value it displays", () => {
    // Both categories round to 3.5 for display, so sorting the rounded value
    // would tie them and fall through to A-Z, picking Alpha. Zeta's true mean
    // (3.54) is higher than Alpha's (3.46).
    const kpi = computeStrongestDomain([
      cov(1, "A", "Alpha", 50, 3.46),
      cov(2, "B", "Zeta", 50, 3.54),
    ]);
    expect(kpi!.name).toBe("Zeta");
    expect(kpi!.avg).toBe(3.5);
  });

  it("returns null when nothing is rated", () => {
    expect(computeStrongestDomain([cov(1, "A", "Cat", 0, 0)])).toBeNull();
  });
});

describe("computeCriticalGap", () => {
  it("returns the worst gap with rated/team-size context", () => {
    const kpi = computeCriticalGap(
      [cov(9, "Django", "Backend", 2, 1.5), cov(8, "Go", "Backend", 4, 2.5)],
      19
    );
    expect(kpi).toEqual({
      skillName: "Django",
      ratedCount: 2,
      teamSize: 19,
    });
  });

  it("returns null when there are no gaps", () => {
    expect(computeCriticalGap([], 19)).toBeNull();
  });

  it("withholds the denominator while the cohort is unknown", () => {
    // The cohort request is separate and can still be loading (or fail) while
    // the gap report is already on screen. Clamping 0 up to the rated count
    // invented a "2 / 2 rated" full bar.
    const kpi = computeCriticalGap([cov(9, "Django", "Backend", 2, 1.5)], 0);
    expect(kpi).toEqual({ skillName: "Django", ratedCount: 2, teamSize: null });
  });

  it("withholds a denominator narrower than the raters", () => {
    const kpi = computeCriticalGap([cov(9, "Django", "Backend", 2, 1.5)], 1);
    expect(kpi!.teamSize).toBeNull();
  });
});

describe("computeVerificationRate", () => {
  it("computes rated / (members × skills) over one cohort", () => {
    const kpi = computeVerificationRate(
      [cov(1, "A", "Cat", 19, 3.0), cov(2, "B", "Cat", 18, 3.0)],
      19
    );
    expect(kpi!.rated).toBe(37);
    expect(kpi!.total).toBe(38);
    expect(kpi!.pct).toBe(97);
  });

  it("withholds the rate when the cohort is narrower than a rated column", () => {
    // A filtered matrix count (1 person) is not the coverage cohort: the
    // coverage payload still reports 19 raters for that skill. Reporting a
    // denominator below the widest column would imply 1900% coverage, and
    // clamping it up to 19 would hide the mismatch behind a believable 100%.
    expect(computeVerificationRate([cov(1, "A", "Cat", 19, 3.0)], 1)).toBeNull();
  });

  it("withholds the rate when the cohort request has not resolved", () => {
    expect(computeVerificationRate([cov(1, "A", "Cat", 19, 3.0)], 0)).toBeNull();
  });

  it("returns null when there are no members or skills", () => {
    expect(computeVerificationRate([], 19)).toBeNull();
    expect(computeVerificationRate([cov(1, "A", "Cat", 1, 3)], 0)).toBeNull();
  });
});

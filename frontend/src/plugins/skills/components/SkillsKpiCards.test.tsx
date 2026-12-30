import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { SkillsKpiCards } from "./SkillsKpiCards";
import type { SkillCoverage } from "../types/skills";

// The proficiency card reads the admin-set level names. Mocked rather than
// wrapped in a QueryClientProvider: these tests cover the KPI arithmetic, and
// the label plumbing is covered in skillKpis.test.ts.
vi.mock("../hooks/useSkillsQueries", () => ({
  useSkillLevelLabels: () => ({ data: { level_3_label: "Solid" } }),
}));

const cov = (
  skill_id: number,
  skill_name: string,
  category_name: string,
  team_count: number,
  avg_level: number
): SkillCoverage => ({ skill_id, skill_name, category_name, team_count, avg_level });

const coverage = [
  cov(1, "Django", "Backend", 19, 2.8),
  cov(2, "Linux", "Infra", 19, 4.2),
  cov(3, "Go", "Backend", 18, 3.9),
];

const gaps = [cov(1, "Django", "Backend", 2, 1.5), cov(3, "Go", "Backend", 4, 2.5)];

describe("SkillsKpiCards", () => {
  it("renders all four KPI cards with computed values", () => {
    render(<SkillsKpiCards coverage={coverage} gaps={gaps} memberCount={19} />);
    expect(screen.getByText("Team average proficiency")).toBeInTheDocument();
    expect(screen.getByText("Highest-rated category")).toBeInTheDocument();
    expect(screen.getByText("Lowest-rated skill below threshold")).toBeInTheDocument();
    expect(screen.getByText("Rating coverage")).toBeInTheDocument();
    // Proficiency: weighted mean of (2.8×19 + 4.2×19 + 3.9×18) / 56 = 3.6.
    expect(screen.getByText("3.6/5")).toBeInTheDocument();
    // Highest-rated category: Infra 4.2 beats Backend (2.8×19 + 3.9×18) / 37 = 3.3.
    expect(screen.getByText("Infra")).toBeInTheDocument();
    expect(screen.getByText("4.2/5 · 19 ratings")).toBeInTheDocument();
    // Critical gap: Django 2/19.
    expect(screen.getByText("Django")).toBeInTheDocument();
    expect(screen.getByText("2 / 19 rated")).toBeInTheDocument();
    // Coverage: (19 + 19 + 18) / (19 × 3) = 56/57 = 98%.
    expect(screen.getByText("98%")).toBeInTheDocument();
    expect(screen.getByText("56 / 57 ratings")).toBeInTheDocument();
  });

  it("names the summary cohort and its cell denominator", () => {
    render(<SkillsKpiCards coverage={coverage} gaps={gaps} memberCount={19} />);
    expect(screen.getByText("All eligible members · 19 members × 3 skills")).toBeInTheDocument();
  });

  it("uses singular nouns for a one-member, one-skill cohort", () => {
    render(
      <SkillsKpiCards coverage={[cov(1, "Django", "Backend", 1, 2)]} gaps={[]} memberCount={1} />
    );
    expect(screen.getByText("All eligible members · 1 member × 1 skill")).toBeInTheDocument();
  });

  it("names the active category, whose skills are the only ones counted", () => {
    // The coverage payload is narrowed to the selected category, so "all
    // eligible members and skills" would overstate what the caption covers.
    render(
      <SkillsKpiCards coverage={coverage} gaps={gaps} memberCount={19} categoryName="Backend" />
    );
    expect(screen.getByText("Backend category · 19 members × 3 skills")).toBeInTheDocument();
  });

  it("labels the cohort without inventing a member count while it loads", () => {
    render(<SkillsKpiCards coverage={coverage} gaps={[]} memberCount={0} />);
    expect(screen.getByText("All eligible members")).toBeInTheDocument();
    expect(screen.queryByText(/0 members/)).not.toBeInTheDocument();
  });

  it("withholds the gap denominator and bar while the cohort request is pending", () => {
    // The gap report can arrive before the separate cohort count. Before this,
    // the card clamped the unknown cohort up to the rated count and drew a
    // full bar, so "2 / 2 rated" looked like a complete, healthy measurement.
    render(<SkillsKpiCards coverage={coverage} gaps={gaps} memberCount={0} />);
    const gapText = screen.getByText("2 rated");
    expect(gapText).toBeInTheDocument();
    expect(gapText.querySelector('[data-testid="kpi-mini-bar"]')).toBeNull();
    expect(screen.queryByText("2 / 2 rated")).not.toBeInTheDocument();
    // The rating-coverage card is withheld for the same reason.
    expect(screen.queryByText("Rating coverage")).not.toBeInTheDocument();
  });

  it("presents rating coverage as a neutral count, not a pass/fail verdict", () => {
    render(<SkillsKpiCards coverage={coverage} gaps={gaps} memberCount={19} />);
    const value = screen.getByText("98%").parentElement;
    expect(value?.className).toContain("text-tone-neutral-text");
    expect(value?.className).not.toContain("text-tone-success-text");
  });

  it("renders nothing when there is no data at all", () => {
    const { container } = render(<SkillsKpiCards coverage={[]} gaps={[]} memberCount={0} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("omits the critical gap card when the gap report is empty", () => {
    render(<SkillsKpiCards coverage={coverage} gaps={[]} memberCount={19} />);
    expect(screen.getByText("Team average proficiency")).toBeInTheDocument();
    expect(screen.queryByText("Lowest-rated skill below threshold")).not.toBeInTheDocument();
  });

  it("omits the proficiency card when nothing is rated", () => {
    render(<SkillsKpiCards coverage={[cov(1, "A", "Cat", 0, 0)]} gaps={[]} memberCount={5} />);
    expect(screen.queryByText("Team average proficiency")).not.toBeInTheDocument();
  });

  it("never labels the team mean as seniority", () => {
    render(<SkillsKpiCards coverage={coverage} gaps={gaps} memberCount={19} />);
    expect(screen.queryByText(/seniority/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/seniority index/i)).not.toBeInTheDocument();
  });

  it("is one strip, two across on a phone", () => {
    render(<SkillsKpiCards coverage={coverage} gaps={gaps} memberCount={19} />);
    const strip = screen.getByRole("region", { name: "Skill summary" });
    expect(strip.firstElementChild).toHaveClass("grid-cols-2", "divide-x");
    // An odd last figure takes the whole phone row instead of leaving a hole.
    expect(strip.firstElementChild).toHaveClass(
      "max-lg:[&>*:last-child:nth-child(odd)]:col-span-2"
    );
  });
});

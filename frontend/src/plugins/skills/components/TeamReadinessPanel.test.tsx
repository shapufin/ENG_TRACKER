import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { skillReadinessService } from "../services/skillsService";
import type { TeamReadiness, TeamReadinessTarget } from "../types/skills";
import { TeamReadinessPanel } from "./TeamReadinessPanel";

vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ user: { id: 7 } }) }));

const target: TeamReadinessTarget = {
  level_id: 3,
  name: "Senior",
  rank: 3,
  state: "ok",
  revision_id: 1,
  effective_from: "2026-01-01",
  required_count: 3,
  held_count: 1,
  eligible_count: 2,
  eligible_cell_count: 6,
  rated_cell_count: 6,
  verified_cell_count: 3,
  rating_coverage_pct: 100,
  verified_coverage_pct: 50,
  rating_stale_count: 0,
  rating_unknown_age_count: 0,
  verification_stale_count: 1,
  verification_unknown_age_count: 0,
  bench_ready_count: 1,
  bench_denominator: 2,
  bench_pct: 50,
};

const team: TeamReadiness = {
  as_of_date: "2026-12-14",
  scope: "matrix",
  field: { id: 2, name: "Infrastructure", code: "INFRA" },
  cohort_count: 6,
  field_assigned_count: 5,
  not_assigned_count: 1,
  unassigned_grade_count: 1,
  grade_distribution: [
    { id: 3, name: "Senior", rank: 3, is_active: true, held_count: 1 },
    { id: 9, name: "Retired", rank: 5, is_active: false, held_count: 2 },
  ],
  levels: [
    target,
    { ...target, level_id: 1, name: "Junior", state: "no_one_below", bench_pct: null },
    { ...target, level_id: 4, name: "Lead", state: "no_standard", bench_pct: null },
  ],
};

function open(fields = [{ id: 2, name: "Infrastructure", code: "INFRA", assigned_count: 5 }]) {
  vi.spyOn(skillReadinessService, "teamFields").mockResolvedValue(fields);
  vi.spyOn(skillReadinessService, "team").mockResolvedValue(team);
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <TeamReadinessPanel />
    </QueryClientProvider>
  );
}

beforeEach(() => vi.restoreAllMocks());

describe("TeamReadinessPanel", () => {
  it("says the matrix cohort counts the viewer and leaves Managers out", async () => {
    open();
    expect(
      await screen.findByText(/Everyone in the matrix, you included \(not Managers\)/)
    ).toBeInTheDocument();
  });

  it("starts on the first Field and shows bench, coverage and distribution", async () => {
    open();
    expect(await screen.findByText("1 of 2 ready (50%)")).toBeInTheDocument();
    expect(skillReadinessService.team).toHaveBeenCalledWith(2, "matrix", expect.anything());
    expect(screen.getByText("No one below this grade")).toBeInTheDocument();
    expect(screen.getByText("No standard published")).toBeInTheDocument();
    expect(screen.getByText("Senior: 1")).toBeInTheDocument();
    expect(screen.getByText("Unassigned grade: 1")).toBeInTheDocument();
  });

  it("states bench rules, stale ratings, unassigned members and inactive grades", async () => {
    open();
    expect(await screen.findByText("Without this Field: 1")).toBeInTheDocument();
    expect(screen.getByText(/critical skills confirmed within 180 days/)).toBeInTheDocument();
    expect(screen.getByText(/Verified 3 of 6 required ratings/)).toBeInTheDocument();
    expect(screen.getByText(/Stale ratings 0/)).toBeInTheDocument();
    expect(screen.getByText("Retired (inactive): 2")).toBeInTheDocument();
  });

  it("says when nobody in scope has a Field", async () => {
    open([]);
    expect(await screen.findByText("No field assignments")).toBeInTheDocument();
    await waitFor(() => expect(skillReadinessService.team).not.toHaveBeenCalled());
    fireEvent.blur(document.body);
  });
});

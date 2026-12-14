import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { skillLevelLabelsService, skillReadinessService } from "../services/skillsService";
import type { ReadinessCard, ReadinessEvaluation } from "../types/skills";
import { ReadinessPanel } from "./ReadinessPanel";

vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ user: { id: 7 } }) }));

const evaluation: ReadinessEvaluation = {
  revision_id: 1,
  effective_from: "2026-01-01",
  state: "evaluated",
  ready: false,
  required_count: 2,
  rated_count: 2,
  verified_count: 1,
  unrated_count: 0,
  unverified_rated_count: 1,
  invalid_count: 0,
  self_readiness_pct: 75,
  verified_readiness_pct: 50,
  calibration_gap_pp: 25,
  rating_coverage_pct: 100,
  verified_coverage_pct: 50,
  rating_stale_count: 0,
  rating_unknown_age_count: 0,
  verification_stale_count: 0,
  verification_unknown_age_count: 0,
  blockers: [{ skill_id: 1, reason: "unverified" }],
  requirements: [
    {
      skill_id: 1,
      skill_name: "Linux",
      required_level: 2,
      is_critical: true,
      current_level: 2,
      verified_level: null,
      invalid: false,
      unmet: true,
      rating_age_days: 3,
      rating_age_state: "fresh",
      verification_age_days: null,
      verification_age_state: "missing",
      blocker_reason: "unverified",
    },
  ],
};

const card: ReadinessCard = {
  field: { id: 2, name: "Infrastructure", code: "INFRA" },
  held_grade: { id: 3, name: "Junior", rank: 1, evaluation },
  next_grade: null,
  below_held_standard: true,
  next_grade_ready: null,
};

function open(results: ReadinessCard[]) {
  vi.spyOn(skillReadinessService, "person").mockResolvedValue(results);
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <ReadinessPanel />
    </QueryClientProvider>
  );
}

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(skillLevelLabelsService, "get").mockResolvedValue({ level_2_label: "Rookie" } as never);
});

describe("ReadinessPanel", () => {
  it("shows exact readiness, counts and the reason for each critical blocker", async () => {
    open([card]);
    expect(await screen.findByText("Infrastructure")).toBeInTheDocument();
    expect(screen.getByText("Assigned grade: Junior")).toBeInTheDocument();
    expect(screen.getByText("50%")).toBeInTheDocument();
    expect(screen.getByText("75%")).toBeInTheDocument();
    expect(screen.getByText("1 of 2 verified")).toBeInTheDocument();
    expect(screen.getByText("Linux: not confirmed by a reviewer")).toBeInTheDocument();
  });

  it.each([
    [{ state: "no_standard", ready: null, verified_readiness_pct: null }, "No standard published"],
    [{ state: "no_ratings" }, "No ratings yet"],
  ] as const)("names the empty state %o", async (change, message) => {
    open([
      { ...card, held_grade: { ...card.held_grade!, evaluation: { ...evaluation, ...change } } },
    ]);
    expect(await screen.findByText(message)).toBeInTheDocument();
  });

  it("says when no grade is assigned or there is no Field", async () => {
    open([{ ...card, held_grade: null }]);
    expect(await screen.findByText("Unassigned grade")).toBeInTheDocument();
  });

  it("uses configured level labels and marks non-critical gaps and invalid ratings", async () => {
    const row = { ...evaluation.requirements[0], is_critical: false, blocker_reason: null };
    open([
      {
        ...card,
        held_grade: {
          ...card.held_grade!,
          evaluation: { ...evaluation, invalid_count: 1, blockers: [], requirements: [row] },
        },
        next_grade: { id: 4, name: "Senior", rank: 2, evaluation },
      },
    ]);
    expect(await screen.findByText("Next grade: Senior")).toBeInTheDocument();
    expect((await screen.findAllByText(/Required L2 Rookie/)).length).toBeGreaterThan(0);
    expect(screen.getByText("Below requirement")).toBeInTheDocument();
    expect(screen.getByText("1 invalid rating")).toBeInTheDocument();
    expect(screen.getByText(/Requirements for Infrastructure, Senior/)).toBeInTheDocument();
  });

  it.each([
    [404, "Readiness is not available for this person."],
    [500, "Failed to load readiness"],
  ])("handles a %i response", async (status, message) => {
    vi.spyOn(skillReadinessService, "person").mockRejectedValue({ response: { status } });
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <ReadinessPanel userId={9} />
      </QueryClientProvider>
    );
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Grade readiness" })).toBeInTheDocument();
  });

  it("says when there are no Field assignments", async () => {
    open([]);
    expect(await screen.findByText("No field assignments")).toBeInTheDocument();
  });
});

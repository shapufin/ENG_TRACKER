import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "@/context/QueryContext";
import { skillReadinessService } from "../services/skillsService";
import { ScorecardSkillsPanel } from "./ScorecardSkillsPanel";

const toastError = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: { error: toastError } }));

vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ user: { id: 7 } }) }));

function open(
  selectedMonth: string,
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
) {
  return render(
    <QueryClientProvider client={client}>
      <ScorecardSkillsPanel selectedMonth={selectedMonth} currentBusinessMonth="2026-12" />
    </QueryClientProvider>
  );
}

beforeEach(() => {
  vi.restoreAllMocks();
  toastError.mockClear();
});

describe("ScorecardSkillsPanel", () => {
  it("does not fetch readiness for any month but the current one", () => {
    const fields = vi.spyOn(skillReadinessService, "teamFields");
    open("2026-11-01");
    expect(screen.getByText("Not recorded for this month")).toBeInTheDocument();
    expect(fields).not.toHaveBeenCalled();
  });

  it("shows the live, dated scorecard cohort for the current month", async () => {
    const fields = vi
      .spyOn(skillReadinessService, "teamFields")
      .mockResolvedValue([{ id: 2, name: "Infrastructure", code: "INFRA", assigned_count: 1 }]);
    const team = vi.spyOn(skillReadinessService, "team").mockResolvedValue({
      as_of_date: "2026-12-14",
      scope: "scorecard",
      field: { id: 2, name: "Infrastructure", code: "INFRA" },
      cohort_count: 1,
      field_assigned_count: 1,
      not_assigned_count: 0,
      unassigned_grade_count: 0,
      grade_distribution: [],
      levels: [],
    });
    open("2026-12-01");
    expect(await screen.findByText("Live as of 14/12/2026")).toBeInTheDocument();
    expect(
      screen.getByText(/Readiness cohort \(excludes Managers and Line Managers\)/)
    ).toBeInTheDocument();
    expect(fields).toHaveBeenCalledWith("scorecard", expect.anything());
    expect(team).toHaveBeenCalledWith(2, "scorecard", expect.anything());
  });

  it("disappears when the viewer is refused", async () => {
    vi.spyOn(skillReadinessService, "teamFields").mockRejectedValue({
      response: { status: 403 },
    });
    const { container } = open("2026-12-01");
    await vi.waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  // The app's own client toasts failed queries, so the hide has to opt out of it.
  it.each(["teamFields", "team"] as const)("hides silently when %s is refused", async (call) => {
    vi.spyOn(skillReadinessService, "teamFields").mockResolvedValue([
      { id: 2, name: "Infrastructure", code: "INFRA", assigned_count: 1 },
    ]);
    vi.spyOn(skillReadinessService, call).mockRejectedValue({ response: { status: 403 } });
    const { container } = open("2026-12-01", createQueryClient());
    await vi.waitFor(() => expect(container).toBeEmptyDOMElement());
    expect(toastError).not.toHaveBeenCalled();
  });

  it("keeps an unavailable service distinct from an empty cohort", async () => {
    vi.spyOn(skillReadinessService, "teamFields").mockRejectedValue({
      response: { status: 500 },
    });
    open("2026-12-01");
    // A server fault is retried by the app's shared policy; this client does not retry.
    expect(
      await screen.findByText("Failed to load bench readiness", undefined, { timeout: 5000 })
    ).toBeInTheDocument();
    expect(screen.queryByText("No field assignments")).not.toBeInTheDocument();
  });
});

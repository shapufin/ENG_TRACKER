import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { SkillProgressionSection } from "./SkillProgressionSection";
import { tlScorecardService } from "../../services/tlScorecardService";

vi.mock("@/context/PluginContext", () => ({
  usePlugins: () => ({ activePlugins: [{ name: "skills" }] }),
}));
vi.mock("../../hooks/useScorecardDirectReports", () => ({
  useScorecardDirectReports: () => ({ data: [{ user: { id: 12 } }] }),
}));
vi.mock("../../services/tlScorecardService", () => ({
  tlScorecardService: { getTeamSkillRatingChanges: vi.fn() },
}));

const renderSection = (visible = true) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const workspace = (shown: boolean) => (
    <QueryClientProvider client={client}>
      <MemoryRouter>{shown && <SkillProgressionSection month="2025-04-01" />}</MemoryRouter>
    </QueryClientProvider>
  );
  const view = render(workspace(visible));
  return { show: (shown: boolean) => view.rerender(workspace(shown)) };
};

describe("Skill Progression", () => {
  it("plots real increases and keeps positive intrinsic dimensions on resize and tab remount", async () => {
    vi.mocked(tlScorecardService.getTeamSkillRatingChanges).mockResolvedValue([
      { changed_at: "2025-03-31T22:15:00Z", old_level: 1, new_level: 2 },
      { changed_at: "2025-04-05T09:00:00Z", old_level: null, new_level: 1 },
      { changed_at: "2025-04-05T09:00:00Z", old_level: 3, new_level: 2 },
    ]);
    const { show } = renderSection();
    const getChart = () => screen.findByRole("img", { name: "Monthly skill rating increases" });
    const checkChart = (chart: HTMLElement) => {
      expect(chart).toHaveAttribute("width", "300");
      expect(chart).toHaveAttribute("height", "64");
      expect(screen.getByText("Apr 25: 1")).toBeInTheDocument();
    };
    checkChart(await getChart());
    expect(tlScorecardService.getTeamSkillRatingChanges).toHaveBeenCalledWith(
      [12],
      "2024-11-01",
      "2025-04-30"
    );
    fireEvent(window, new Event("resize"));
    checkChart(await getChart());
    show(false);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    show(true);
    checkChart(await getChart());
  });

  it("shows an empty message without plotting synthetic values", async () => {
    vi.mocked(tlScorecardService.getTeamSkillRatingChanges).mockResolvedValue([]);
    renderSection();
    expect(await screen.findByText(/No skill rating increases/)).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });
});

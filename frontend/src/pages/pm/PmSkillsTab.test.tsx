import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { matrixService, userSkillService } from "@/plugins/skills/services/skillsService";
import { ticketKPIService } from "@/plugins/ticket_kpi/services/ticketKPIService";
import { pmMetricsService } from "@/services/pmMetricsService";
import type { PmTeamMember } from "@/services/pmWorkspaceService";
import { PmSkillsTab } from "./PmSkillsTab";

vi.mock("@/plugins/skills/services/skillsService", () => ({
  matrixService: { matrix: vi.fn() },
  userSkillService: { list: vi.fn() },
}));
vi.mock("@/plugins/ticket_kpi/services/ticketKPIService", () => ({
  ticketKPIService: { getMonthlySummary: vi.fn() },
}));
vi.mock("@/services/pmMetricsService", () => ({
  pmMetricsService: { getTickets: vi.fn(), getOvertimeBands: vi.fn() },
}));

const member = (id: number, name: string, clients: string[] = []): PmTeamMember => ({
  id,
  name,
  team_name: "Alpha",
  seniority: "Mid",
  techs: [],
  clients,
  on_leave_today: false,
  balance: null,
});

const team = [
  member(1, "Ada Lovelace", ["North"]),
  member(2, "Grace Hopper", ["South"]),
  member(3, "Alan Turing"),
];

const matrixRow = (
  user_id: number,
  full_name: string,
  skills: { skill_id: number; skill_name: string; level: number }[]
) => ({
  user_id,
  username: full_name.toLowerCase().replace(/ /g, "_"),
  full_name,
  skills: skills.map((skill, index) => ({
    user_skill_id: user_id * 100 + index,
    skill_id: skill.skill_id,
    skill_name: skill.skill_name,
    category_name: "Engineering",
    level: skill.level,
  })),
});

const matrixFixture = {
  count: 3,
  next: null,
  previous: null,
  results: [
    matrixRow(1, "Ada Lovelace", [
      { skill_id: 1, skill_name: "React", level: 5 },
      { skill_id: 2, skill_name: "SQL", level: 2 },
      { skill_id: 3, skill_name: "Python", level: 3 },
    ]),
    matrixRow(2, "Grace Hopper", [{ skill_id: 1, skill_name: "React", level: 4 }]),
  ],
};

function renderTab() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <PmSkillsTab managerId={3} teamMembers={team} today="2026-12-20" />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe("PmSkillsTab", () => {
  beforeEach(() => {
    vi.mocked(matrixService.matrix).mockResolvedValue(matrixFixture as never);
    vi.mocked(userSkillService.list).mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    } as never);
  });

  it("ranks coverage cards and marks skills without a level-4+ holder as Gap", async () => {
    renderTab();
    expect(await screen.findByText("Covered")).toBeInTheDocument();
    expect(screen.getAllByText("Gap")).toHaveLength(2);
    expect(screen.getByText("2 at level 4+").parentElement).toHaveTextContent("avg 4.5");
    expect(screen.getByText("2 of 3 rated")).toBeInTheDocument();
    expect(
      screen.getAllByText("0 at level 4+").map((item) => item.parentElement?.textContent)
    ).toContain("0 at level 4+avg 2.0");
    // Most-rated skill first: React (2 ratings) ahead of SQL and Python (1 each, name order).
    const cards = screen.getAllByText(/at level 4\+/);
    expect(cards[0].closest("div")?.parentElement?.textContent).toContain("React");
  });

  it("summarises strongest skills and only invents a weakest at three ratings", async () => {
    renderTab();
    const adaRow = await screen.findByRole("row", { name: /ada lovelace/i });
    expect(within(adaRow).getByText("React")).toBeInTheDocument();
    expect(within(adaRow).getByText("Python")).toBeInTheDocument();
    expect(within(adaRow).getByText("SQL · 2/5")).toBeInTheDocument();
    const graceRow = screen.getByRole("row", { name: /grace hopper/i });
    expect(within(graceRow).getByText("—")).toBeInTheDocument();
    expect(within(graceRow).queryByText(/Weakest:/)).not.toBeInTheDocument();
  });

  it("expands every rating of one person as bars", async () => {
    renderTab();
    const bars = await screen.findByRole("button", { name: /Bars for Ada Lovelace/i });
    fireEvent.click(bars);
    expect(bars).toHaveAttribute("aria-expanded", "true");
    const list = screen.getByRole("list", { name: /Skill levels of Ada Lovelace/i });
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(within(list).getByText("2/5")).toBeInTheDocument();
    fireEvent.click(bars);
    expect(screen.queryByRole("list", { name: /Skill levels of/i })).not.toBeInTheDocument();
    // Nobody without ratings gets an empty panel to open.
    expect(screen.queryByRole("button", { name: /Bars for Alan Turing/i })).not.toBeInTheDocument();
  });

  it("shows unrated cells as an en dash with a screen-reader label in the full matrix", async () => {
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "Full matrix" }));
    expect(screen.getByRole("columnheader", { name: "React" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "SQL" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Python" })).toBeInTheDocument();
    const alanRow = screen.getByRole("row", { name: /alan turing/i });
    expect(within(alanRow).getAllByText("Not rated")).toHaveLength(3);
    const adaRow = screen.getByRole("row", { name: /ada lovelace/i });
    expect(within(adaRow).getByText("5/5")).toBeInTheDocument();
    expect(within(adaRow).getByText("2/5")).toBeInTheDocument();
  });

  it("opens the employee drawer on the skills tab", async () => {
    renderTab();
    const adaRow = await screen.findByRole("row", { name: /ada lovelace/i });
    fireEvent.click(within(adaRow).getByRole("button", { name: "Open Ada Lovelace" }));
    expect(await screen.findByText("No skills recorded.")).toBeInTheDocument();
    expect(userSkillService.list).toHaveBeenCalledWith({ user_id: 1, page: 1 });
  });

  it("shows the empty state when nobody has ratings", async () => {
    vi.mocked(matrixService.matrix).mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    } as never);
    renderTab();
    expect(await screen.findByText("No skill ratings recorded for this team.")).toBeInTheDocument();
  });
});

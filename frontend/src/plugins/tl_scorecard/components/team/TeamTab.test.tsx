import React from "react";
import { render, screen, waitFor, fireEvent, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { TeamTab } from "./TeamTab";
import { tlScorecardService } from "../../services/tlScorecardService";
import type { TeamMemberSummary } from "../../types/tlScorecard";

vi.mock("../../services/tlScorecardService", () => ({
  tlScorecardService: {
    getTeamMembers: vi.fn(),
    listMeetingPlans: vi.fn(),
  },
}));

const MEMBER: TeamMemberSummary = {
  id: 7,
  full_name: "Bora Zeta",
  username: "bora",
  email: "bora@example.com",
  seniority_level: "mid",
  wage: { gross_monthly: "150000.00", effective_from: "2026-01-01", status: "ok" },
  leave: {
    total_days: "20.0",
    used_days: "5.0",
    pending_days: "2.0",
    available_days: "13.0",
    upcoming: [
      {
        start_date: "2026-11-03",
        end_date: "2026-11-04",
        request_type: "vacation",
        business_days: 2,
      },
    ],
  },
  epr: {
    year: 2026,
    goal_count: 5,
    goal_setting_done: true,
    mid_year_done: false,
    final_review_done: false,
    next_stage: "mid_year",
  },
  governance: {
    open_pip: true,
    pip_status: "active",
    open_idle_flags: 2,
    open_absences: 1,
    pending_promotion: false,
  },
  meetings: { last_one_on_one_on: "2026-10-01", plan: null },
};

const OTHER: TeamMemberSummary = {
  ...MEMBER,
  id: 8,
  full_name: "Ilir Gjoka",
  username: "ilir",
  email: "ilir@example.com",
  seniority_level: null,
  wage: { gross_monthly: null, effective_from: null, status: "missing" },
  epr: {
    ...MEMBER.epr,
    goal_setting_done: false,
    mid_year_done: false,
    next_stage: "goal_setting",
  },
  governance: {
    open_pip: false,
    pip_status: null,
    open_idle_flags: 0,
    open_absences: 0,
    pending_promotion: true,
  },
};

const DUE_PLAN = {
  cadence: "weekly" as const,
  cadence_day_of_week: 2,
  cadence_nth_week: null,
  cadence_display: "Weekly (Wednesday)",
  next_due_on: "2026-11-18",
  status: "overdue" as const,
  moved_from: null,
  moved_reason: null,
};

const renderTab = (canHold = true) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <TeamTab canHold={canHold} />
      </MemoryRouter>
    </QueryClientProvider>
  );
};

describe("TeamTab", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // DataTable measures its container; jsdom has no ResizeObserver.
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
        unobserve() {}
      }
    );
    (tlScorecardService.getTeamMembers as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: [MEMBER, OTHER],
    });
    (tlScorecardService.listMeetingPlans as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: [],
    });
  });

  it("renders one row per team member and the real team stats", async () => {
    renderTab();

    expect(await screen.findByText("Bora Zeta")).toBeInTheDocument();
    expect(screen.getByText("Ilir Gjoka")).toBeInTheDocument();
    expect(screen.getAllByText("PIP").length).toBeGreaterThan(0);
  });

  it("shows four tiles: reports, 1-on-1s due, EPR final and goals, governance", async () => {
    (tlScorecardService.getTeamMembers as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: [{ ...MEMBER, meetings: { last_one_on_one_on: null, plan: DUE_PLAN } }, OTHER],
    });
    renderTab();
    await screen.findByText("Bora Zeta");

    const tiles = screen.getByRole("group", { name: "Team snapshot" });
    expect(tiles).toHaveTextContent("Direct reports2");
    expect(tiles).toHaveTextContent("1-on-1s due1");
    expect(tiles).toHaveTextContent("1 overdue");
    // 0 of 2 final reviews, 1 of 2 goals set; the ring is the final-review share.
    expect(tiles).toHaveTextContent("EPR final reviews0/2");
    expect(tiles).toHaveTextContent("Goals set 1/2");
    expect(
      within(tiles).getByRole("img", { name: /EPR final review progress/i }).parentElement
    ).toHaveTextContent("0%");
    expect(tiles).toHaveTextContent("Open governance2");
    // Part of the roster surface, and counted over everybody, whatever the search shows.
    expect(screen.getByTestId("team-roster")).toContainElement(tiles);
    fireEvent.change(screen.getByPlaceholderText(/search/i), { target: { value: "Ilir" } });
    expect(tiles).toHaveTextContent("Direct reports2");
  });

  it("draws no divider above the roster, which now starts the tab", async () => {
    renderTab();
    await screen.findByText("Bora Zeta");
    const heading = screen.getByRole("heading", { name: "Direct Reports Roster" });
    expect(heading.closest("section")).not.toHaveClass("border-t");
  });

  it("narrows the roster by scope chip and search", async () => {
    const done = { ...MEMBER.epr, mid_year_done: true, final_review_done: true };
    (tlScorecardService.getTeamMembers as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: [
        { ...MEMBER, epr: done, meetings: { last_one_on_one_on: null, plan: DUE_PLAN } },
        OTHER,
      ],
    });
    renderTab();
    await screen.findByText("Bora Zeta");

    fireEvent.click(screen.getByRole("button", { name: "Due or overdue 1" }));
    expect(screen.getByText("Bora Zeta")).toBeInTheDocument();
    expect(screen.queryByText("Ilir Gjoka")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "EPR pending 1" }));
    expect(screen.getByText("Ilir Gjoka")).toBeInTheDocument();
    expect(screen.queryByText("Bora Zeta")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "All 2" }));
    fireEvent.change(screen.getByRole("searchbox", { name: "Search team members" }), {
      target: { value: "gjoka" },
    });
    expect(screen.getByText("Ilir Gjoka")).toBeInTheDocument();
    expect(screen.queryByText("Bora Zeta")).not.toBeInTheDocument();
  });

  it("marks a due row in its cell, without washing the row", async () => {
    (tlScorecardService.getTeamMembers as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: [{ ...MEMBER, meetings: { last_one_on_one_on: null, plan: DUE_PLAN } }, OTHER],
    });
    renderTab();
    const row = (await screen.findByText("Bora Zeta")).closest("tr") as HTMLElement;
    expect(row.className).not.toContain("bg-tone-danger-surface");
    expect(row.className).not.toContain("bg-tone-info-surface");
    expect(within(row).getByText("Overdue")).toBeInTheDocument();
    const start = within(row).getByRole("button", { name: /start 1-on-1 with bora zeta/i });
    expect(start.className).toContain("border-control-edge");
    expect(start.className).not.toContain("bg-primary");
    const other = screen.getByText("Ilir Gjoka").closest("tr") as HTMLElement;
    expect(other.className).not.toContain("bg-tone");
  });

  it("links Records to that person's records without opening the panel", async () => {
    renderTab();
    await screen.findByText("Bora Zeta");

    const link = screen.getByRole("link", { name: "Records for Bora Zeta" });
    expect(link).toHaveAttribute("href", "/tl-scorecard?tab=records&member=7");
    fireEvent.click(link);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("offers Log meeting to a Manager who does not hold 1-on-1s", async () => {
    renderTab(false);
    await screen.findByText("Bora Zeta");
    expect(screen.getByRole("button", { name: "Log meeting with Bora Zeta" })).toBeInTheDocument();
  });

  it("says the leave column is what is left", async () => {
    renderTab();
    await screen.findByText("Bora Zeta");
    expect(screen.getByRole("columnheader", { name: /Leave left/ })).toBeInTheDocument();
  });

  it("shows the employee code under the name when one is set", async () => {
    (tlScorecardService.getTeamMembers as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: [{ ...MEMBER, code: "EMP-7" }, OTHER],
    });
    renderTab();

    const row = (await screen.findByText("Bora Zeta")).closest("tr") as HTMLElement;
    expect(within(row).getByText(/EMP-7/)).toBeInTheDocument();
    const otherRow = screen.getByText("Ilir Gjoka").closest("tr") as HTMLElement;
    expect(within(otherRow).queryByText(/EMP-/)).not.toBeInTheDocument();
  });

  it("shows governance badges and why a wage is missing", async () => {
    renderTab();
    await screen.findByText("Bora Zeta");

    const row = screen.getByText("Bora Zeta").closest("tr") as HTMLElement;
    expect(within(row).getByText("Idle x 2")).toBeInTheDocument();
    expect(within(row).getByText("Absence x 1")).toBeInTheDocument();

    const otherRow = screen.getByText("Ilir Gjoka").closest("tr") as HTMLElement;
    expect(within(otherRow).getByText("Promotion")).toBeInTheDocument();
    expect(within(otherRow).getByText("No wage")).toHaveAttribute(
      "title",
      "No wage for this month"
    );
  });

  it("tells a conflicting wage apart from a missing one, in the row and the panel", async () => {
    const conflicting: TeamMemberSummary = {
      ...OTHER,
      wage: { gross_monthly: null, effective_from: null, status: "conflict" },
    };
    (tlScorecardService.getTeamMembers as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: [MEMBER, conflicting],
    });
    renderTab();
    await screen.findByText("Ilir Gjoka");

    const conflictingRow = screen.getByText("Ilir Gjoka").closest("tr") as HTMLElement;
    expect(
      within(conflictingRow).getByTitle("Conflicting wage records, check payroll")
    ).toBeInTheDocument();
    expect(within(conflictingRow).queryByTitle("No wage for this month")).not.toBeInTheDocument();

    // No Eye button anymore (single action duplicated row click) — the row opens the panel.
    fireEvent.click(conflictingRow);
    const panel = await screen.findByRole("dialog");
    expect(within(panel).getByText("Conflicting wage records, check payroll")).toBeInTheDocument();
  });

  it("opens the member detail panel from the row with wage, leave and EPR values", async () => {
    renderTab();
    await screen.findByText("Bora Zeta");

    // The single Eye action duplicated row click, so the Actions column was
    // removed — the row itself (mouse and keyboard) opens the panel.
    const row = screen.getByText("Bora Zeta").closest("tr") as HTMLElement;
    fireEvent.click(row);

    const panel = await screen.findByRole("dialog");
    expect(within(panel).getByText("Compensation")).toBeInTheDocument();
    // Intl puts a non-breaking space between digit groups; match any whitespace.
    expect(within(panel).getByText(/150\s000\sLek/)).toBeInTheDocument();
    expect(within(panel).getByText("13 d")).toBeInTheDocument();
    expect(within(panel).getByText("Goal setting")).toBeInTheDocument();
    expect(within(panel).getByText("Mid-year")).toBeInTheDocument();
    expect(within(panel).getByText("2 business days")).toBeInTheDocument();
  });

  it("opening the panel fires no extra request", async () => {
    renderTab();
    await screen.findByText("Bora Zeta");

    const row = screen.getByText("Bora Zeta").closest("tr") as HTMLElement;
    fireEvent.keyDown(row, { key: "Enter" });
    await screen.findByRole("dialog");

    expect(tlScorecardService.getTeamMembers).toHaveBeenCalledTimes(1);
  });

  it("never shows a Restricted placeholder", async () => {
    renderTab();
    await screen.findByText("Bora Zeta");
    const row = screen.getByText("Bora Zeta").closest("tr") as HTMLElement;
    fireEvent.click(row);
    await screen.findByRole("dialog");

    expect(screen.queryByText(/restricted/i)).not.toBeInTheDocument();
  });

  it("shows an empty state when the team has no members", async () => {
    (tlScorecardService.getTeamMembers as ReturnType<typeof vi.fn>).mockResolvedValue({ data: [] });
    renderTab();

    expect(await screen.findByText("No team members yet")).toBeInTheDocument();
  });

  it("hides pay by default and reveals it when toggled", async () => {
    renderTab();
    await screen.findByText("Bora Zeta");

    expect(screen.getByText("••••••")).toBeInTheDocument();
    expect(screen.queryByText(/150\s000\sLek/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Show pay" }));
    expect(screen.getByText(/150\s000\sLek/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Hide pay" }));
    expect(screen.getByText("••••••")).toBeInTheDocument();
  });

  it("shows a retryable error when the team cannot load", async () => {
    (tlScorecardService.getTeamMembers as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error("boom")
    );
    renderTab();

    await waitFor(() => expect(screen.getByText("Couldn't load your team")).toBeInTheDocument());
  });
});

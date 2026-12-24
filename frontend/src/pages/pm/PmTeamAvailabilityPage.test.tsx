import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { PmTeamAvailabilityPage } from "./PmTeamAvailabilityPage";
import {
  pmWorkspaceService,
  type PmLineManagerSummary,
  type PmWorkspaceLeaveRow,
} from "@/services/pmWorkspaceService";
import { triggerCsvDownload } from "@/lib/pmLeaveUtils";

vi.mock("@/services/pmWorkspaceService", () => ({
  pmWorkspaceService: {
    getLineManagers: vi.fn(),
    getLineManagerTeam: vi.fn(),
    getLeaveWindow: vi.fn(),
  },
}));

vi.mock("@/lib/pmLeaveUtils", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/pmLeaveUtils")>();
  return {
    ...actual,
    triggerCsvDownload: vi.fn(),
  };
});

const lineManagers: PmLineManagerSummary[] = [
  {
    id: 10,
    name: "Bledi Kola",
    team_name: "Alpha",
    seniority: "Lead",
    clients: ["Acme", "Beta"],
    team_size: 3,
    away_today: 1,
    on_leave_today: false,
    pending_leave_count: 0,
    oldest_pending_days: null,
    balance: { year: 2026, allowance: 20, carry_over: 0, used: 2, pending: 0, remaining: 18 },
  },
];

const leaveRows: PmWorkspaceLeaveRow[] = [
  {
    id: 1,
    user_id: 21,
    user_name: "=SUM(A1)",
    is_line_manager: false,
    line_manager_ids: [10],
    team_name: "Alpha",
    seniority: "Senior",
    clients: ["Acme", "Beta"],
    request_type: "vacation",
    status: "approved",
    start_date: "2026-12-14",
    end_date: "2026-12-16",
    days_in_window: 2,
    days_counted: 3,
    is_half_day: false,
    half_day_period: null,
    decided_by: null,
    decided_at: null,
    // Ensure UI never leaks employee reason even if present in mock data.
    reason: "SECRET EMPLOYEE REASON",
  },
  {
    id: 2,
    user_id: 22,
    user_name: "Arti Hoxha",
    is_line_manager: false,
    line_manager_ids: [10],
    team_name: "Alpha",
    seniority: "Mid",
    clients: ["Beta"],
    request_type: "vacation",
    status: "pending",
    start_date: "2026-12-18",
    end_date: "2026-12-19",
    days_in_window: 2,
    days_counted: 2,
    is_half_day: false,
    half_day_period: null,
    decided_by: null,
    decided_at: null,
  },
  {
    id: 3,
    user_id: 10,
    user_name: "Bledi Kola",
    is_line_manager: true,
    line_manager_ids: [10],
    team_name: "Alpha",
    seniority: "Lead",
    clients: ["Acme"],
    request_type: "vacation",
    status: "approved",
    start_date: "2026-12-20",
    end_date: "2026-12-21",
    days_in_window: 2,
    days_counted: 2,
    is_half_day: false,
    half_day_period: null,
    decided_by: null,
    decided_at: null,
  },
];

const renderPage = () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/pm/team-availability"]}>
        <PmTeamAvailabilityPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
};

describe("PmTeamAvailabilityPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(pmWorkspaceService.getLineManagerTeam).mockResolvedValue({
      line_manager_id: 10,
      business_today: "2026-12-15",
      results: [],
    });
    vi.mocked(pmWorkspaceService.getLineManagers).mockResolvedValue({
      business_today: "2026-12-15",
      results: lineManagers,
    });
    vi.mocked(pmWorkspaceService.getLeaveWindow).mockResolvedValue({
      business_today: "2026-12-15",
      from: "2026-12-15",
      to: "2026-12-28",
      results: leaveRows,
    });
  });

  it("reports roster loading errors instead of showing an incomplete team", async () => {
    vi.mocked(pmWorkspaceService.getLineManagerTeam).mockRejectedValue(new Error("unavailable"));
    renderPage();
    expect(await screen.findByText(/Could not load roster for Bledi Kola/i)).toBeInTheDocument();
  });

  it("renders mutually exclusive status counts, redacts reasons, and omits employee decision buttons", async () => {
    renderPage();

    expect(await screen.findByRole("button", { name: "All (3)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Away now (1)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Approved upcoming (1)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pending (1)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Export CSV \(3\)/i })).toBeInTheDocument();

    expect(screen.queryByText("SECRET EMPLOYEE REASON")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Approve\b/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Reject\b/i })).not.toBeInTheDocument();
  });

  it("links a Line Manager to their detail view from availability", async () => {
    renderPage();
    const section = await screen.findByRole("region", { name: "Bledi Kola team availability" });
    expect(
      within(section)
        .getAllByRole("link", { name: "Bledi Kola" })
        .every((link) => link.getAttribute("href") === "/pm/line-managers/10")
    ).toBe(true);
  });

  it("opens an employee leave drawer using the paired team roster", async () => {
    vi.mocked(pmWorkspaceService.getLineManagerTeam).mockResolvedValue({
      line_manager_id: 10,
      business_today: "2026-12-15",
      results: [
        {
          id: 21,
          name: "=SUM(A1)",
          team_name: "Alpha",
          seniority: null,
          techs: [],
          clients: ["Acme"],
          on_leave_today: true,
          balance: null,
        },
      ],
    });
    renderPage();
    const section = await screen.findByRole("region", { name: "Bledi Kola team availability" });
    fireEvent.click(
      within(within(section).getByRole("table")).getByRole("button", { name: "=SUM(A1)" })
    );
    expect(await screen.findByRole("dialog", { name: "=SUM(A1)" })).toBeInTheDocument();
    expect(await screen.findByText(/Leave history · 2026/)).toBeInTheDocument();
    expect(screen.queryByText("SECRET EMPLOYEE REASON")).not.toBeInTheDocument();
  });

  it("switches to By Client deduplicated view, exports formula-safe CSV, and resets filters", async () => {
    renderPage();
    await screen.findByRole("button", { name: "All (3)" });

    fireEvent.click(screen.getByRole("button", { name: "By Client" }));
    const clientSection = await screen.findByRole("region", { name: "Availability by client" });
    expect(
      within(clientSection).getByRole("button", { name: "All clients: 3 people with leave" })
    ).toBeInTheDocument();
    expect(
      within(clientSection).getByRole("button", { name: "Acme: 2 of 2 people with leave" })
    ).toBeInTheDocument();
    expect(
      within(clientSection).getByRole("button", { name: "Beta: 2 of 3 people with leave" })
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Export CSV \(3\)/i }));
    expect(triggerCsvDownload).toHaveBeenCalledTimes(1);
    const csv = vi.mocked(triggerCsvDownload).mock.calls[0][1];
    expect(csv).toContain(",'=SUM(A1),");
    expect(csv.trim().split("\r\n")).toHaveLength(4);

    fireEvent.click(
      within(clientSection).getByRole("button", { name: "Acme: 2 of 2 people with leave" })
    );
    expect(screen.getByRole("button", { name: /Export CSV \(2\)/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(await screen.findByRole("button", { name: /Export CSV \(3\)/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "By Line Manager" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
  });

  it("names Line Managers and the date range in the availability CSV", async () => {
    renderPage();
    await screen.findByRole("button", { name: "All (3)" });
    fireEvent.click(screen.getByRole("button", { name: /Export CSV \(3\)/i }));
    const csv = vi.mocked(triggerCsvDownload).mock.calls[0][1];
    expect(csv.split("\r\n")[0]).toContain("Line Manager,Date range");
    expect(csv).toContain("Bledi Kola");
    const from = (screen.getByLabelText("From") as HTMLInputElement).value;
    const to = (screen.getByLabelText("To") as HTMLInputElement).value;
    expect(csv).toContain(`${from} to ${to}`);
  });

  it("counts people, not requests, per client and shows how many are assigned", async () => {
    const member = (id: number, clients: string[]) => ({
      id,
      name: `Member ${id}`,
      team_name: "Alpha",
      seniority: null,
      techs: [],
      clients,
      on_leave_today: false,
      balance: null,
    });
    vi.mocked(pmWorkspaceService.getLineManagerTeam).mockResolvedValue({
      line_manager_id: 10,
      business_today: "2026-12-15",
      results: [member(21, ["Acme", "Beta"]), member(22, ["Beta"]), member(23, ["Acme"])],
    });
    vi.mocked(pmWorkspaceService.getLeaveWindow).mockResolvedValue({
      business_today: "2026-12-15",
      from: "2026-12-15",
      to: "2026-12-28",
      results: [
        ...leaveRows,
        { ...leaveRows[1], id: 4, start_date: "2026-12-22", end_date: "2026-12-22" },
      ],
    });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "By Client" }));

    expect(
      await screen.findByRole("button", { name: "Beta: 2 of 3 people with leave" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "All clients: 3 people with leave" })
    ).toBeInTheDocument();
  });

  it("rejects ranges exceeding 400 days and swaps when To precedes From", async () => {
    renderPage();
    await screen.findByLabelText("From");

    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2025-01-01" } });
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-12-31" } });

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Date range cannot exceed 400 days."
    );
    expect(screen.getByRole("button", { name: /Export CSV/i })).toBeDisabled();
    expect(screen.queryByText(/No recorded leave in this range/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/No Line Managers paired/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Today" }));
    await waitFor(() =>
      expect(pmWorkspaceService.getLeaveWindow).toHaveBeenLastCalledWith({
        from: "2026-12-15",
        to: "2026-12-15",
      })
    );

    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-12-20" } });
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-12-10" } });
    await waitFor(() =>
      expect(pmWorkspaceService.getLeaveWindow).toHaveBeenLastCalledWith({
        from: "2026-12-10",
        to: "2026-12-20",
      })
    );
  });

  it("shows explicit error state instead of zero absences when API fails", async () => {
    vi.mocked(pmWorkspaceService.getLeaveWindow).mockRejectedValueOnce(new Error("network"));
    renderPage();

    expect(await screen.findByText("Could not load team availability")).toBeInTheDocument();
    expect(screen.getByText(/Errors are never shown as zero absences/i)).toBeInTheDocument();
  });

  it("scopes roster errors to the affected Line Manager section", async () => {
    const lm2: PmLineManagerSummary = {
      ...lineManagers[0],
      id: 20,
      name: "Arben Duka",
      team_name: "Beta",
    };
    vi.mocked(pmWorkspaceService.getLineManagers).mockResolvedValueOnce({
      business_today: "2026-12-15",
      results: [lineManagers[0], lm2],
    });
    vi.mocked(pmWorkspaceService.getLineManagerTeam).mockImplementation(async (lmId) => {
      if (lmId === 20) throw new Error("roster down");
      return {
        line_manager_id: 10,
        business_today: "2026-12-15",
        results: [
          {
            id: 99,
            name: "Gerti Leka",
            team_name: "Alpha",
            seniority: "Senior",
            clients: ["Acme"],
            techs: [],
            on_leave_today: false,
            balance: {
              year: 2026,
              allowance: 20,
              carry_over: 0,
              used: 0,
              pending: 0,
              remaining: 20,
            },
          },
        ],
      };
    });

    renderPage();

    expect(await screen.findByText("Could not load roster for Arben Duka")).toBeInTheDocument();
    const alphaSection = screen.getByRole("region", { name: "Bledi Kola team availability" });
    expect(within(alphaSection).getAllByText("Gerti Leka").length).toBeGreaterThan(0);
    expect(within(alphaSection).queryByText(/Could not load roster/i)).not.toBeInTheDocument();
  });

  const member = (id: number, name: string) => ({
    id,
    name,
    team_name: "Alpha",
    seniority: null,
    techs: [],
    clients: [],
    on_leave_today: false,
    balance: null,
  });
  const mockRoster = (...results: ReturnType<typeof member>[]) =>
    vi.mocked(pmWorkspaceService.getLineManagerTeam).mockResolvedValue({
      line_manager_id: 10,
      business_today: "2026-12-15",
      results,
    });
  const mockLeave = (results: PmWorkspaceLeaveRow[]) =>
    vi.mocked(pmWorkspaceService.getLeaveWindow).mockResolvedValue({
      business_today: "2026-12-15",
      from: "2026-12-15",
      to: "2026-12-28",
      results,
    });

  it("opens the View drawer on the leave's own month", async () => {
    mockRoster(member(21, "Jan Person"));
    mockLeave([
      {
        ...leaveRows[0],
        user_name: "Jan Person",
        start_date: "2027-03-05",
        end_date: "2027-03-06",
      },
    ]);
    renderPage();
    const section = await screen.findByRole("region", { name: "Bledi Kola team availability" });
    fireEvent.click(within(section).getByRole("button", { name: "View Jan Person" }));
    const dialog = await screen.findByRole("dialog", { name: "Jan Person" });
    expect((await within(dialog).findAllByText("05/03/2027 – 06/03/2027")).length).toBeGreaterThan(
      0
    );
  });

  it("lists working members as phone cards too", async () => {
    mockRoster(member(30, "Idle Person"));
    mockLeave([]);
    renderPage();
    const section = await screen.findByRole("region", { name: "Bledi Kola team availability" });
    await within(section).findByRole("table");
    const cards = section.querySelector<HTMLElement>(".md\\:hidden")!;
    expect(within(cards).getByRole("button", { name: "Idle Person" })).toBeInTheDocument();
    expect(within(cards).getByText("Working")).toBeInTheDocument();
  });

  it("says the Line Manager's own pending leave waits for the PM", async () => {
    mockLeave([{ ...leaveRows[2], status: "pending" }]);
    renderPage();
    const section = await screen.findByRole("region", { name: "Bledi Kola team availability" });
    expect((await within(section).findAllByText("Pending your decision")).length).toBeGreaterThan(
      0
    );
    expect(within(section).getByText(/1 pending your decision/)).toBeInTheDocument();
    expect(within(section).queryByText(/not confirmed/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Export CSV/ }));
    expect(vi.mocked(triggerCsvDownload).mock.calls[0][1]).toContain("Pending your decision");
  });
});

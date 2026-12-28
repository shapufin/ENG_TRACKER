import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
import { computeAvailabilityStats } from "./pmAvailability";

vi.mock("@/services/pmWorkspaceService", () => ({
  pmWorkspaceService: {
    getLineManagers: vi.fn(),
    getLineManagerTeam: vi.fn(),
    getLeaveWindow: vi.fn(),
  },
}));

vi.mock("./pmAvailability", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./pmAvailability")>();
  return { ...actual, computeAvailabilityStats: vi.fn(actual.computeAvailabilityStats) };
});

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
    clients: ["Acme"],
    team_size: 3,
    away_today: 1,
    on_leave_today: false,
    pending_leave_count: 0,
    oldest_pending_days: null,
    balance: { year: 2026, allowance: 20, carry_over: 0, used: 2, pending: 0, remaining: 18 },
  },
];

const leaveRow = (
  over: Partial<PmWorkspaceLeaveRow> &
    Pick<PmWorkspaceLeaveRow, "id" | "user_id" | "user_name" | "start_date" | "end_date">
): PmWorkspaceLeaveRow => ({
  is_line_manager: false,
  line_manager_ids: [10],
  team_name: "Alpha",
  seniority: "Mid",
  clients: ["Beta"],
  request_type: "leave",
  status: "approved",
  days_in_window: 2,
  days_counted: null,
  is_half_day: false,
  half_day_period: null,
  decided_by: null,
  decided_at: null,
  ...over,
});

const leaveRows: PmWorkspaceLeaveRow[] = [
  leaveRow({
    id: 1,
    user_id: 21,
    user_name: "=SUM(A1)",
    clients: ["Acme", "Beta"],
    start_date: "2026-12-14",
    end_date: "2026-12-16",
    // Ensure the UI never leaks an employee reason even if present in the data.
    reason: "SECRET EMPLOYEE REASON",
  }),
  leaveRow({
    id: 2,
    user_id: 22,
    user_name: "Arti Hoxha",
    status: "pending",
    start_date: "2026-12-18",
    end_date: "2026-12-19",
  }),
  leaveRow({
    id: 3,
    user_id: 10,
    user_name: "Bledi Kola",
    is_line_manager: true,
    clients: ["Acme"],
    request_type: "vacation",
    start_date: "2026-12-22",
    end_date: "2026-12-23",
  }),
];

const member = (id: number, name: string, clients: string[] = []) => ({
  id,
  name,
  team_name: "Alpha",
  seniority: null,
  techs: [],
  clients,
  on_leave_today: false,
  balance: null,
});
const ROSTER = [
  member(21, "=SUM(A1)", ["Acme", "Beta"]),
  member(22, "Arti Hoxha", ["Beta"]),
  member(23, "Idle Person", ["Acme"]),
];

const mockLeave = (results: PmWorkspaceLeaveRow[]) =>
  vi.mocked(pmWorkspaceService.getLeaveWindow).mockResolvedValue({
    business_today: "2026-12-15",
    from: "2026-12-15",
    to: "2026-12-28",
    results,
  });

const renderPage = () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/pm/team-availability"]}>
        <PmTeamAvailabilityPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
  return client;
};

const teamSection = () => screen.findByRole("region", { name: "Bledi Kola team availability" });
const bars = (scope: HTMLElement) =>
  within(scope).queryAllByRole("button", { name: /, (approved|pending),/ });
const figure = (label: string) => screen.getByText(label).closest("div")!.parentElement!;
const csvLines = () => vi.mocked(triggerCsvDownload).mock.calls[0][1].trim().split("\r\n");
const pickRange = (from: string, to: string) => {
  fireEvent.click(screen.getByRole("button", { name: /^Date range/ }));
  fireEvent.change(screen.getByLabelText("Start date"), { target: { value: from } });
  fireEvent.change(screen.getByLabelText("End date"), { target: { value: to } });
  fireEvent.click(screen.getByRole("button", { name: "Apply" }));
};

describe("PmTeamAvailabilityPage", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-15T09:00:00Z"));
    vi.clearAllMocks();
    // Radix Select and Popover need these; jsdom has neither.
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
        unobserve() {}
      }
    );
    Element.prototype.scrollIntoView = vi.fn();
    vi.mocked(pmWorkspaceService.getLineManagerTeam).mockResolvedValue({
      line_manager_id: 10,
      business_today: "2026-12-15",
      results: ROSTER,
    });
    vi.mocked(pmWorkspaceService.getLineManagers).mockResolvedValue({
      business_today: "2026-12-15",
      results: lineManagers,
    });
    mockLeave(leaveRows);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("shows four figures for today, the period and what is waiting", async () => {
    mockLeave([leaveRows[0], leaveRows[1], { ...leaveRows[2], status: "pending" }]);
    renderPage();
    await teamSection();
    expect(figure("Out today")).toHaveTextContent("1");
    expect(figure("Out in period")).toHaveTextContent("3");
    expect(figure("Waiting for you")).toHaveTextContent("1");
    expect(figure("Waiting for LM")).toHaveTextContent("1");
  });

  it("says the most people out on one day and hides who is not on leave", async () => {
    mockLeave([
      leaveRows[0],
      { ...leaveRows[1], start_date: "2026-12-16", end_date: "2026-12-17" },
    ]);
    renderPage();
    const section = await teamSection();
    expect(section).toHaveTextContent("most out on one day: 2 of 4 (16/12)");
    expect(within(section).queryByText("Idle Person")).not.toBeInTheDocument();
    const more = within(section).getByRole("button", { name: "+ 2 not on leave" });
    expect(more).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(more);
    expect(within(section).getByRole("button", { name: "Idle Person" })).toBeInTheDocument();
    expect(within(section).getAllByRole("link", { name: "Bledi Kola" }).length).toBeGreaterThan(0);
  });

  it("draws a bar per request with accessible text and no leave type beside the name", async () => {
    renderPage();
    const section = await teamSection();
    expect(bars(section)).toHaveLength(3);
    expect(
      within(section).getByRole("button", {
        name: /Arti Hoxha, employee, pending, 18\/12\/2026 – 19\/12\/2026.*2 working days/,
      })
    ).toBeInTheDocument();
    expect(within(section).queryByText("Annual leave")).not.toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "View" })).not.toBeInTheDocument();
    expect(screen.queryByText("SECRET EMPLOYEE REASON")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^(Approve|Reject)\b/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/does not guarantee/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "About these figures" }));
    expect(await screen.findByText(/does not guarantee staffing coverage/)).toBeInTheDocument();
  });

  it("filters to approved or waiting and exports the rows shown", async () => {
    renderPage();
    const section = await teamSection();
    fireEvent.click(screen.getByRole("button", { name: "Waiting" }));
    expect(bars(section)).toHaveLength(1);
    expect(within(section).queryByRole("button", { name: /not on leave/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Export CSV (1)" }));
    expect(csvLines()).toHaveLength(2);
    expect(csvLines()[1]).toContain("Arti Hoxha");
    expect(csvLines()[1]).toContain("Pending Line Manager decision");

    fireEvent.click(screen.getByRole("button", { name: "Approved" }));
    expect(bars(section)).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Export CSV (2)" })).toBeInTheDocument();
  });

  it("exports formula-safe rows with working days and the range, managers first", async () => {
    renderPage();
    await teamSection();
    fireEvent.click(screen.getByRole("button", { name: "Export CSV (3)" }));
    const [header, ...rows] = csvLines();
    expect(header).toContain("Working days in range");
    expect(header).toContain("Line Manager,Date range");
    expect(rows.map((row) => row.split(",")[1])).toEqual(["Bledi Kola", "'=SUM(A1)", "Arti Hoxha"]);
    expect(rows[0]).toContain("2026-12-15 to 2026-12-28");
  });

  it("groups by client with its on-leave share, and reset goes back to managers", async () => {
    renderPage();
    await teamSection();
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Group availability by" }), {
      key: "ArrowDown",
    });
    fireEvent.click(await screen.findByRole("option", { name: "Client" }));

    const acme = await screen.findByRole("region", { name: "Acme availability" });
    expect(acme).toHaveTextContent("2 of 3 on leave");
    expect(within(acme).getByRole("button", { name: "+ 1 not on leave" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Beta availability" })).toHaveTextContent(
      "2 of 2 on leave"
    );
    // One row per client a person works for, exactly as shown.
    fireEvent.click(screen.getByRole("button", { name: "Export CSV (4)" }));
    expect(
      csvLines()
        .slice(1)
        .map((row) => row.split(",")[0])
    ).toEqual(["Acme", "Acme", "Beta", "Beta"]);

    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(await teamSection()).toBeInTheDocument();
  });

  it("searches rows without changing the team's own figures", async () => {
    renderPage();
    const section = await teamSection();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search team availability" }), {
      target: { value: "arti" },
    });
    expect(bars(section)).toHaveLength(1);
    expect(section).toHaveTextContent("of 4");
    expect(screen.getByRole("button", { name: "Export CSV (1)" })).toBeInTheDocument();
  });

  it("applies presets and shows the range as dd/mm/yyyy", async () => {
    renderPage();
    await teamSection();
    expect(screen.getByRole("button", { name: /^Date range/ })).toHaveTextContent(
      "15/12/2026 - 28/12/2026"
    );
    fireEvent.click(screen.getByRole("button", { name: "Month" }));
    await waitFor(() =>
      expect(pmWorkspaceService.getLeaveWindow).toHaveBeenLastCalledWith({
        from: "2026-12-01",
        to: "2026-12-31",
      })
    );
    fireEvent.click(screen.getByRole("button", { name: "Today" }));
    await waitFor(() =>
      expect(pmWorkspaceService.getLeaveWindow).toHaveBeenLastCalledWith({
        from: "2026-12-15",
        to: "2026-12-15",
      })
    );
  });

  it("test_annual_filtered_export_without_year_wide_grid", async () => {
    mockLeave([leaveRows[0], leaveRows[1]]);
    renderPage();
    await teamSection();
    // 93 and 400 days, both ends included.
    for (const [from, to] of [
      ["01/01/2026", "03/04/2026"],
      ["01/01/2026", "04/02/2027"],
    ]) {
      pickRange(from, to);
      const section = await teamSection();
      await waitFor(() =>
        expect(
          within(section).getByRole("list", { name: "Bledi Kola leave timeline" })
        ).toHaveTextContent("18/12/2026 – 19/12/2026")
      );
      expect(bars(section)).toHaveLength(0);
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(screen.getByText(/more than 92 days are shown as a list/i)).toBeInTheDocument();
    }
    fireEvent.change(screen.getByLabelText("Search team availability"), {
      target: { value: "Arti" },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Export CSV (1)" }));
    expect(csvLines()).toHaveLength(2);
    expect(csvLines()[1]).toContain("Arti Hoxha");
  });

  it("rejects ranges exceeding 400 days without showing zero absences", async () => {
    renderPage();
    await teamSection();
    pickRange("01/01/2026", "05/02/2027");
    expect(await screen.findByRole("alert")).toHaveTextContent("Choose 400 days or fewer");
    expect(screen.getByRole("button", { name: /Export CSV/i })).toBeDisabled();
    expect(screen.queryByText("Out today")).not.toBeInTheDocument();
    expect(screen.queryByText(/No recorded leave/i)).not.toBeInTheDocument();
  });

  it("does not claim nobody is out today when today is outside the dates", async () => {
    renderPage();
    await teamSection();
    pickRange("01/01/2027", "10/01/2027");
    await waitFor(() => expect(figure("Out today")).toHaveTextContent("today is outside"));
  });

  it("shows explicit error state instead of zero absences when API fails", async () => {
    vi.mocked(pmWorkspaceService.getLeaveWindow).mockRejectedValueOnce(new Error("network"));
    renderPage();
    expect(await screen.findByText("Could not load team availability")).toBeInTheDocument();
    expect(screen.getByText(/Errors are never shown as zero absences/i)).toBeInTheDocument();
  });

  it("scopes roster errors to the affected Line Manager section", async () => {
    vi.mocked(pmWorkspaceService.getLineManagers).mockResolvedValueOnce({
      business_today: "2026-12-15",
      results: [lineManagers[0], { ...lineManagers[0], id: 20, name: "Arben Duka" }],
    });
    vi.mocked(pmWorkspaceService.getLineManagerTeam).mockImplementation(async (lmId) => {
      if (lmId === 20) throw new Error("roster down");
      return { line_manager_id: 10, business_today: "2026-12-15", results: ROSTER };
    });
    renderPage();
    expect(await screen.findByText("Could not load roster for Arben Duka")).toBeInTheDocument();
    expect(await teamSection()).not.toHaveTextContent(/Could not load roster/i);
  });

  it("opens the drawer from the name on the leave's own month", async () => {
    mockLeave([
      { ...leaveRows[1], status: "approved", start_date: "2027-03-05", end_date: "2027-03-06" },
    ]);
    renderPage();
    const section = await teamSection();
    fireEvent.click(within(section).getByRole("button", { name: "Arti Hoxha" }));
    const dialog = await screen.findByRole("dialog", { name: "Arti Hoxha" });
    expect((await within(dialog).findAllByText("05/03/2027 – 06/03/2027")).length).toBeGreaterThan(
      0
    );
  });

  it("opens the details of a bar with a way into the drawer", async () => {
    renderPage();
    const section = await teamSection();
    fireEvent.click(within(section).getByRole("button", { name: /Arti Hoxha, employee, pending/ }));
    const details = within(section).getByRole("region", { name: "Selected leave event details" });
    expect(details).toHaveTextContent("Pending Line Manager decision");
    fireEvent.click(within(details).getByRole("button", { name: "Arti Hoxha" }));
    expect(await screen.findByRole("dialog", { name: "Arti Hoxha" })).toBeInTheDocument();
  });

  it("says the Line Manager's own pending leave waits for the PM", async () => {
    mockLeave([{ ...leaveRows[2], status: "pending" }]);
    renderPage();
    const section = await teamSection();
    fireEvent.click(
      within(section).getByRole("button", { name: /Bledi Kola, Line Manager, pending/ })
    );
    expect(section).toHaveTextContent("Pending your decision");
    fireEvent.click(screen.getByRole("button", { name: /Export CSV/ }));
    expect(csvLines()[1]).toContain("Pending your decision");
  });

  it("names the date button with the dates it shows", async () => {
    renderPage();
    await teamSection();
    expect(
      screen.getByRole("button", { name: "Date range: 15/12/2026 - 28/12/2026" })
    ).toBeInTheDocument();
  });

  it("isolates one client in the groups, figures and CSV", async () => {
    mockLeave([
      leaveRows[0],
      { ...leaveRows[1], status: "approved", start_date: "2026-12-15", end_date: "2026-12-15" },
      leaveRows[2],
    ]);
    renderPage();
    await teamSection();
    expect(screen.queryByRole("combobox", { name: "Client" })).not.toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Group availability by" }), {
      key: "ArrowDown",
    });
    fireEvent.click(await screen.findByRole("option", { name: "Client" }));
    fireEvent.keyDown(await screen.findByRole("combobox", { name: "Client" }), {
      key: "ArrowDown",
    });
    fireEvent.click(await screen.findByRole("option", { name: "Acme" }));

    expect(screen.getByRole("region", { name: "Acme availability" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Beta availability" })).not.toBeInTheDocument();
    expect(figure("Out today")).toHaveTextContent("1");
    expect(figure("Out in period")).toHaveTextContent("2");
    fireEvent.click(screen.getByRole("button", { name: "Export CSV (2)" }));
    expect(
      csvLines()
        .slice(1)
        .map((line) => line.split(",")[0])
    ).toEqual(["Acme", "Acme"]);
  });

  it("offers a retry and no 'not on leave' list in client view when a roster failed", async () => {
    vi.mocked(pmWorkspaceService.getLineManagerTeam).mockRejectedValue(new Error("down"));
    renderPage();
    await teamSection();
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Group availability by" }), {
      key: "ArrowDown",
    });
    fireEvent.click(await screen.findByRole("option", { name: "Client" }));
    expect(await screen.findByText("Could not load some team rosters")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /not on leave/ })).not.toBeInTheDocument();
    vi.mocked(pmWorkspaceService.getLineManagerTeam).mockResolvedValue({
      line_manager_id: 10,
      business_today: "2026-12-15",
      results: ROSTER,
    });
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(await screen.findByRole("button", { name: "+ 1 not on leave" })).toBeInTheDocument();
  });

  it("shows team and Line Manager in the bar details", async () => {
    renderPage();
    const section = await teamSection();
    fireEvent.click(within(section).getByRole("button", { name: /Arti Hoxha, employee, pending/ }));
    const details = within(section).getByRole("region", { name: "Selected leave event details" });
    expect(details).toHaveTextContent("Team: Alpha");
    expect(details).toHaveTextContent("Line Manager: Bledi Kola");
    expect(details).toHaveTextContent("Seniority: Mid");
  });

  it("shows the leave rows before any roster arrives, with no team total", async () => {
    vi.mocked(pmWorkspaceService.getLineManagerTeam).mockReturnValue(new Promise(() => {}));
    renderPage();
    const section = await teamSection();
    expect(bars(section)).toHaveLength(3);
    expect(section).toHaveTextContent("team size loading");
    expect(section).not.toHaveTextContent(/ of \d/);
    expect(within(section).queryByRole("button", { name: /not on leave/ })).not.toBeInTheDocument();
  });

  it("drops a roster the viewer has lost access to", async () => {
    const client = renderPage();
    const section = await teamSection();
    await waitFor(() => expect(section).toHaveTextContent("of 4"));
    vi.mocked(pmWorkspaceService.getLineManagerTeam).mockRejectedValue({
      response: { status: 403 },
    });
    await client.refetchQueries({ queryKey: ["pm", "workspace", "line-managers", 10, "team"] });
    expect(await screen.findByText("Could not load roster for Bledi Kola")).toBeInTheDocument();
    expect(section).not.toHaveTextContent("of 4");
    expect(within(section).queryByRole("button", { name: /not on leave/ })).not.toBeInTheDocument();
  });

  it("does not recompute the team statistics while the viewer types", async () => {
    renderPage();
    const section = await teamSection();
    await waitFor(() => expect(section).toHaveTextContent("of 4"));
    const calls = vi.mocked(computeAvailabilityStats).mock.calls.length;
    expect(calls).toBeGreaterThan(0);
    const box = screen.getByRole("searchbox", { name: "Search team availability" });
    for (const value of ["a", "ar", "arti"]) fireEvent.change(box, { target: { value } });
    expect(bars(section)).toHaveLength(1);
    expect(computeAvailabilityStats).toHaveBeenCalledTimes(calls);
  });
});

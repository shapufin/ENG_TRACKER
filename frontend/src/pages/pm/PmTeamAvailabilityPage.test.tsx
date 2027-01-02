import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
    clients: ["Acme"],
    team_size: 3,
    away_today: 1,
    on_leave_today: false,
    pending_leave_count: 0,
    oldest_pending_days: null,
    balance: { year: 2026, allowance: 20, carry_over: 0, used: 2, pending: 0, remaining: 18 },
  },
];
const secondManager: PmLineManagerSummary = {
  ...lineManagers[0],
  id: 11,
  name: "Arben Duka",
  team_name: "Gamma",
};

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

const results = () => screen.findByRole("table", { name: "Recorded leave" });
const table = () => screen.getByRole("table", { name: "Recorded leave" });
/** One row per team, excluding the column headings. */
const teamRows = () =>
  within(table())
    .getAllByRole("row")
    .filter((item) => within(item).queryAllByRole("cell").length > 0);
const rowTexts = () => teamRows().map((item) => item.textContent ?? "");
const openFilters = () => fireEvent.click(screen.getByRole("button", { name: "Filters" }));
const choose = async (filter: string, option: string) => {
  fireEvent.keyDown(screen.getByRole("combobox", { name: filter }), { key: "ArrowDown" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const search = (value: string) =>
  fireEvent.change(screen.getByLabelText("Search team availability"), { target: { value } });
const exportButton = () => screen.getByRole("button", { name: /^Export CSV/ });
const refuse = (status: number) => Object.assign(new Error("refused"), { response: { status } });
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

  it("shows one anonymous summary per team on desktop and mobile and exports it", async () => {
    mockLeave([
      ...leaveRows,
      { ...leaveRows[1], id: 9 },
      { ...leaveRows[0], id: 10, user_id: 99, team_name: "=Other" },
    ]);
    renderPage();
    const shown = await results();
    expect(within(shown).getAllByRole("row")).toHaveLength(3);
    expect(within(shown).getByRole("row", { name: "Alpha 3 2 2" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Alpha" })).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(
      /Arti Hoxha|Bledi Kola|SUM\(A1\)|SECRET EMPLOYEE REASON|Acme|Beta/
    );
    expect(within(shown).queryByRole("link")).not.toBeInTheDocument();
    fireEvent.click(exportButton());
    expect(csvLines()).toEqual([
      "Team,People with leave,Approved requests,Pending requests,Date range",
      "'=Other,1,1,0,2026-12-15 to 2026-12-28",
      "Alpha,3,2,2,2026-12-15 to 2026-12-28",
    ]);
    expect(csvLines().join()).not.toMatch(/Arti|Bledi|SUM|SECRET/);
  });

  it("searches teams only and filters request status", async () => {
    renderPage();
    await results();
    search("Arti");
    expect(screen.getByText("No leave matches your filters.")).toBeInTheDocument();
    search("Alpha");
    openFilters();
    expect(screen.queryByRole("combobox", { name: "Line Manager" })).not.toBeInTheDocument();
    await choose("Status", "Pending");
    expect(within(table()).getByRole("row", { name: "Alpha 1 0 1" })).toBeInTheDocument();
    fireEvent.click(exportButton());
    expect(csvLines()[1]).toContain("Alpha,1,0,1");
  });

  it("asks for the dates of each preset, and Reset restores 14 days", async () => {
    renderPage();
    await results();
    expect(
      screen.getByRole("button", { name: "Date range: 15/12/2026 - 28/12/2026" })
    ).toBeInTheDocument();
    for (const [name, from, to] of [
      ["This month", "2026-12-01", "2026-12-31"],
      ["Today", "2026-12-15", "2026-12-15"],
      ["Reset", "2026-12-15", "2026-12-28"],
    ]) {
      fireEvent.click(screen.getByRole("button", { name }));
      await waitFor(() =>
        expect(
          screen.getByRole("button", {
            name: `Date range: ${from.split("-").reverse().join("/")} - ${to.split("-").reverse().join("/")}`,
          })
        ).toBeInTheDocument()
      );
      expect(pmWorkspaceService.getLeaveWindow).toHaveBeenCalledWith({ from, to });
    }
  });

  describe("after midnight in Tirane", () => {
    const name = (from: string, to: string) =>
      `Date range: ${from.split("-").reverse().join("/")} - ${to.split("-").reverse().join("/")}`;
    const nextMonth = () => vi.setSystemTime(new Date("2026-12-31T23:30:00Z")); // 00:30 on 1 January

    it.each([
      ["This month", "2027-01-01", "2027-01-31"],
      ["Today", "2027-01-01", "2027-01-01"],
      ["Reset", "2027-01-01", "2027-01-14"],
    ])("%s starts from the new day", async (preset, from, to) => {
      renderPage();
      await results();
      search("a");
      nextMonth();
      fireEvent.click(screen.getByRole("button", { name: preset }));
      expect(await screen.findByRole("button", { name: name(from, to) })).toBeInTheDocument();
      expect(pmWorkspaceService.getLeaveWindow).toHaveBeenLastCalledWith({ from, to });
    });

    it("moves a preset by itself, and leaves chosen dates alone", async () => {
      vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
      vi.setSystemTime(new Date("2026-12-15T09:00:00Z"));
      renderPage();
      await results();
      nextMonth();
      act(() => void vi.advanceTimersByTime(60_000));
      expect(
        await screen.findByRole("button", { name: name("2027-01-01", "2027-01-14") })
      ).toBeInTheDocument();
      await results();
      pickRange("05/01/2027", "06/01/2027");
      vi.setSystemTime(new Date("2027-01-02T09:00:00Z"));
      act(() => void vi.advanceTimersByTime(60_000));
      expect(
        screen.getByRole("button", { name: name("2027-01-05", "2027-01-06") })
      ).toBeInTheDocument();
    });
  });

  describe("when the pairings change", () => {
    const pair = (...rows: PmLineManagerSummary[]) =>
      vi
        .mocked(pmWorkspaceService.getLineManagers)
        .mockResolvedValue({ business_today: "2026-12-15", results: rows });
    const DEA = {
      ...leaveRows[1],
      id: 4,
      user_id: 24,
      user_name: "Dea Muka",
      line_manager_ids: [11],
    };
    const refreshManagers = (client: QueryClient) =>
      act(() => client.refetchQueries({ queryKey: ["pm", "workspace", "line-managers"] }));

    it("exports nothing once nobody is paired", async () => {
      const client = renderPage();
      await results();
      pair();
      await refreshManagers(client);
      expect(await screen.findByText("No Line Managers are paired with you.")).toBeInTheDocument();
      expect(exportButton()).toBeDisabled();
      expect(exportButton()).not.toHaveTextContent("3");
    });

    it("holds back the old list until the new team's leave is there", async () => {
      pair(...lineManagers, secondManager);
      mockLeave([...leaveRows, DEA]);
      const client = renderPage();
      await results();
      expect(rowTexts()).toHaveLength(1);
      vi.mocked(pmWorkspaceService.getLeaveWindow).mockReturnValue(new Promise(() => {}));
      pair(...lineManagers);
      await refreshManagers(client);
      await waitFor(() => expect(screen.queryAllByText("Dea Muka")).toHaveLength(0));
      expect(screen.queryByRole("table")).not.toBeInTheDocument();
      expect(exportButton()).toBeDisabled();
    });

    it("leaves out a request of nobody paired", async () => {
      mockLeave([...leaveRows, DEA]);
      renderPage();
      await results();
      expect(rowTexts()).toHaveLength(1);
      expect(exportButton()).toHaveTextContent("(1)");
      expect(screen.queryByText("Dea Muka")).not.toBeInTheDocument();
    });
  });

  it("lists 400 days and refuses 401 without a request or old results", async () => {
    renderPage();
    await results();
    pickRange("01/01/2026", "04/02/2027");
    await results();
    expect(pmWorkspaceService.getLeaveWindow).toHaveBeenLastCalledWith({
      from: "2026-01-01",
      to: "2027-02-04",
    });
    const calls = vi.mocked(pmWorkspaceService.getLeaveWindow).mock.calls.length;
    pickRange("01/01/2026", "05/02/2027");
    expect(await screen.findByRole("alert")).toHaveTextContent("Choose 400 days or fewer.");
    expect(pmWorkspaceService.getLeaveWindow).toHaveBeenCalledTimes(calls);
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByText(/\d+ requests?/)).not.toBeInTheDocument();
    expect(exportButton()).toBeDisabled();
  });

  it("says it is loading", async () => {
    vi.mocked(pmWorkspaceService.getLeaveWindow).mockReturnValue(new Promise(() => {}));
    renderPage();
    expect((await screen.findByText("Loading leave…")).closest("[aria-busy='true']")).toBeTruthy();
    expect(exportButton()).toBeDisabled();
  });

  it("tells no pairing, an empty period and a failure apart", async () => {
    mockLeave([]);
    renderPage();
    expect(await screen.findByText("No leave recorded for these dates.")).toBeInTheDocument();
    cleanup();

    vi.mocked(pmWorkspaceService.getLineManagers).mockResolvedValueOnce({
      business_today: "2026-12-15",
      results: [],
    });
    renderPage();
    expect(await screen.findByText("No Line Managers are paired with you.")).toBeInTheDocument();
    cleanup();

    vi.mocked(pmWorkspaceService.getLeaveWindow).mockRejectedValueOnce(new Error("down"));
    renderPage();
    expect(await screen.findByText("Couldn’t load leave.")).toBeInTheDocument();
    expect(screen.queryByText(/\d+ requests?/)).not.toBeInTheDocument();
    expect(exportButton()).toBeDisabled();
    mockLeave(leaveRows);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(within(await results()).getAllByRole("row")).toHaveLength(2);
  });

  it.each(["getLeaveWindow", "getLineManagers"] as const)(
    "clears everything already shown once %s is refused",
    async (method) => {
      const client = renderPage();
      await results();
      vi.mocked(pmWorkspaceService[method]).mockRejectedValue(refuse(403));
      await act(() => client.refetchQueries({ queryKey: ["pm", "workspace"] }));
      expect(
        await screen.findByText("You no longer have access to this page.")
      ).toBeInTheDocument();
      expect(screen.queryByRole("table")).not.toBeInTheDocument();
      expect(screen.queryByText("Arti Hoxha")).not.toBeInTheDocument();
      expect(screen.queryByText(/\d+ requests?/)).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: /Retry|Export|Filters/ })
      ).not.toBeInTheDocument();
    }
  );
});

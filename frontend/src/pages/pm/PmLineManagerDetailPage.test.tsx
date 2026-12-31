import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { pmWorkspaceService } from "@/services/pmWorkspaceService";
import { matrixService } from "@/plugins/skills/services/skillsService";
import { leaveService } from "@/services/leaveService";
import { PmLineManagerDetailPage } from "./PmLineManagerDetailPage";
import { loadLatestSharedNote } from "./pmLatestSharedNote";
import { pmScorecardService } from "@/services/pmScorecardService";
import { pmMetricsService } from "@/services/pmMetricsService";

vi.mock("@/services/pmMetricsService", () => ({
  pmMetricsService: { getSla: vi.fn(), getTickets: vi.fn(), getOvertimeBands: vi.fn() },
}));
import { triggerCsvDownload } from "@/lib/pmLeaveUtils";

vi.mock("@/lib/pmLeaveUtils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pmLeaveUtils")>()),
  triggerCsvDownload: vi.fn(),
}));

vi.mock("@/services/pmWorkspaceService", () => ({
  pmWorkspaceService: {
    getLineManagers: vi.fn(),
    getLineManagerTeam: vi.fn(),
    getLeaveWindow: vi.fn(),
  },
}));
vi.mock("@/plugins/skills/services/skillsService", () => ({ matrixService: { matrix: vi.fn() } }));
vi.mock("@/services/leaveService", () => ({
  leaveService: { getPmRequests: vi.fn(), approve: vi.fn(), reject: vi.fn() },
}));
vi.mock("@/components/ui/select", () => ({
  Select: ({
    children,
    value,
    onValueChange,
    name,
  }: {
    children: React.ReactNode;
    value: string;
    onValueChange: (value: string) => void;
    name?: string;
  }) => (
    <select aria-label={name} value={value} onChange={(event) => onValueChange(event.target.value)}>
      {children}
    </select>
  ),
  SelectTrigger: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  SelectItem: ({ value, children }: { value: string; children: React.ReactNode }) => (
    <option value={value}>{children}</option>
  ),
}));

describe("PmLineManagerDetailPage", () => {
  it("asks the server for the newest shared note only", async () => {
    const fetch = vi
      .spyOn(pmScorecardService, "getLatestNote")
      .mockResolvedValue({ shared_summary: "Published note" } as never);
    expect(await loadLatestSharedNote(3, "meeting")).toMatchObject({
      shared_summary: "Published note",
    });
    expect(fetch).toHaveBeenCalledWith(3, "meeting");
    fetch.mockRestore();
  });
  it("keeps the manager switcher available if the team endpoint rejects the current pairing", async () => {
    vi.mocked(pmWorkspaceService.getLineManagers).mockResolvedValue({
      business_today: "2026-12-20",
      results: [{ id: 3, name: "Manager A", team_name: "Alpha" }],
    } as never);
    vi.mocked(pmWorkspaceService.getLineManagerTeam).mockRejectedValue(new Error("Not found"));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/pm/line-managers/3"]}>
          <Routes>
            <Route path="/pm/line-managers/:managerId" element={<PmLineManagerDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(await screen.findByText("Team unavailable")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Line Manager" })).toBeInTheDocument();
    // Leave does not need the roster, so the PM can still decide there.
    expect(screen.getByRole("tab", { name: "Leave" })).toBeInTheDocument();
  });
  it("puts the breadcrumb and identity in one white header band", async () => {
    mockPairedTeam();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/pm/line-managers/3"]}>
          <Routes>
            <Route path="/pm/line-managers/:managerId" element={<PmLineManagerDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );
    const title = await screen.findByRole("heading", { level: 1, name: "Manager A" });
    const band = screen.getByTestId("pm-page-header");
    expect(band).toHaveClass("bg-card", "border-b");
    expect(band).toContainElement(title);
    expect(band).toContainElement(screen.getByRole("link", { name: /open pm scorecard/i }));
  });
  const mockPairedTeam = () => {
    vi.mocked(pmWorkspaceService.getLineManagers).mockResolvedValue({
      business_today: "2026-12-20",
      results: [
        { id: 3, name: "Manager A", team_name: "Alpha" },
        { id: 4, name: "Manager B", team_name: "Beta" },
      ],
    } as never);
    vi.mocked(pmWorkspaceService.getLineManagerTeam).mockResolvedValue({
      line_manager_id: 3,
      business_today: "2026-12-20",
      results: [
        {
          id: 9,
          name: "Employee A",
          team_name: "Alpha",
          clients: ["Client A"],
          techs: [],
          on_leave_today: false,
          balance: null,
        },
      ],
    } as never);
    vi.mocked(pmWorkspaceService.getLeaveWindow).mockResolvedValue({
      from: "2026-12-01",
      to: "2026-12-31",
      business_today: "2026-12-20",
      results: [
        {
          id: 1,
          user_id: 9,
          user_name: "Employee A",
          clients: [],
          days_in_window: 2,
          line_manager_ids: [3],
          start_date: "2026-12-30",
          end_date: "2027-01-03",
          status: "approved",
          request_type: "vacation",
        },
        {
          id: 2,
          user_id: 99,
          user_name: "Outside employee",
          clients: [],
          days_in_window: 2,
          line_manager_ids: [4],
          start_date: "2026-12-30",
          end_date: "2027-01-03",
          status: "approved",
          request_type: "vacation",
        },
        {
          id: 3,
          user_id: 3,
          user_name: "Manager A",
          days_in_window: 1,
          is_line_manager: true,
          line_manager_ids: [],
          clients: ["Client B"],
          start_date: "2026-12-25",
          end_date: "2026-12-25",
          status: "pending",
          request_type: "vacation",
        },
      ],
    } as never);
    vi.mocked(leaveService.getPmRequests).mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [
        {
          id: 8,
          user: 3,
          user_full_name: "Manager A",
          start_date: "2026-12-28",
          end_date: "2026-12-29",
          status: "pending",
          request_type: "vacation",
          days_requested: 2,
          submitted_at: "2026-12-18T10:00:00Z",
        },
      ],
    } as never);
    const matrixPage = {
      count: 2,
      next: null,
      previous: null,
      results: [
        {
          user_id: 9,
          username: "employee",
          full_name: "Employee A",
          skills: [
            {
              user_skill_id: 11,
              skill_id: 1,
              skill_name: "Python",
              category_name: "Engineering",
              level: 4,
            },
          ],
        },
        {
          user_id: 99,
          username: "outside",
          full_name: "Outside employee",
          skills: [
            {
              user_skill_id: 12,
              skill_id: 2,
              skill_name: "Hidden skill",
              category_name: "Other",
              level: 5,
            },
          ],
        },
      ],
    };
    vi.mocked(matrixService.matrix).mockImplementation(
      async (filters) =>
        ({
          ...matrixPage,
          next: filters?.page === 1 ? "?page=2" : null,
          results:
            filters?.page === 1 ? matrixPage.results.slice(1) : matrixPage.results.slice(0, 1),
        }) as never
    );
  };

  const renderDetail = () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/pm/line-managers/3"]}>
          <Routes>
            <Route path="/pm/line-managers/:managerId" element={<PmLineManagerDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );
  };

  it("loads the paired manager and their scoped team", async () => {
    mockPairedTeam();
    renderDetail();
    expect(await screen.findByRole("heading", { name: "Manager A" })).toBeInTheDocument();
    // Table row and phone card.
    expect(await screen.findAllByText("Employee A")).toHaveLength(2);
    expect(pmWorkspaceService.getLineManagerTeam).toHaveBeenCalledWith(3);
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Leave" }), { button: 0 });
    const exportButton = await screen.findByRole("button", {
      name: /export manager and team leave csv \(2\).*2026-12/i,
    });
    fireEvent.click(exportButton);
    const [filename, csv] = vi.mocked(triggerCsvDownload).mock.calls[0];
    expect(filename).toBe("pm-team-leave-3-2026-12.csv");
    expect(csv).toContain("Employee A");
    expect(csv).toContain("Manager A");
    expect(csv).not.toContain("Outside employee");
    expect(screen.getByRole("button", { name: /Leave history & balance/i })).toBeInTheDocument();
    expect(
      (await screen.findAllByRole("button", { name: /Approve leave for Manager A/i })).length
    ).toBeGreaterThan(0);
    expect(leaveService.getPmRequests).toHaveBeenCalledWith({
      user: 3,
      status: "pending",
      page: 1,
      page_size: 50,
    });
    expect(await screen.findByText(/History follows the current team/i)).toBeInTheDocument();
    expect(
      await screen.findByRole("button", { name: /Employee A.*approved.*30\/12\/2026/i })
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Search team leave"), {
      target: { value: "Employee A" },
    });
    expect(
      screen.queryByRole("button", { name: /Manager A.*pending.*25\/12\/2026/i })
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "List" }));
    expect((await screen.findAllByText(/30\/12\/2026/)).length).toBeGreaterThan(0);
    expect(
      (await screen.findAllByRole("button", { name: "Open Employee A" })).length
    ).toBeGreaterThan(0);
    expect(screen.queryByText(/25\/12\/2026/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Search team leave"), { target: { value: "" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Leave status" }), {
      target: { value: "pending" },
    });
    expect(screen.getAllByText(/25\/12\/2026/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/30\/12\/2026/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Timeline" }));
    expect(
      screen.getByRole("button", { name: /Manager A.*pending.*25\/12\/2026/i })
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Employee A.*approved/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));
    expect(screen.queryByText("Outside employee")).not.toBeInTheDocument();
    expect(pmWorkspaceService.getLeaveWindow).toHaveBeenCalledWith({
      from: "2026-12-01",
      to: "2026-12-31",
    });
  });

  it("gives phones a team card list with the status and a way to open the person", async () => {
    mockPairedTeam();
    renderDetail();
    const list = await screen.findByRole("list", { name: "Team members" });
    expect(list).toHaveClass("md:hidden");
    const card = within(list).getByText("Employee A").closest("li")!;
    expect(within(card).getByText(/^(Working|On leave)$/)).toBeInTheDocument();
    fireEvent.click(within(card).getByRole("button", { name: /Employee A|View/ }));
    expect(await screen.findByRole("dialog", { name: "Employee A" })).toBeInTheDocument();
  });

  it("moves between months and keeps the chosen client", async () => {
    mockPairedTeam();
    renderDetail();
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Leave" }), { button: 0 });
    await screen.findByRole("option", { name: "Client B" });
    fireEvent.change(screen.getByRole("combobox", { name: "Client" }), {
      target: { value: "Client B" },
    });
    vi.mocked(pmWorkspaceService.getLeaveWindow).mockResolvedValueOnce({
      from: "2027-01-01",
      to: "2027-01-31",
      business_today: "2026-12-20",
      results: [],
    });
    fireEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(await screen.findByRole("heading", { name: /January 2027/ })).toBeInTheDocument();
    expect(await screen.findByText(/No recorded leave matches/)).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Client B" })).toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: "Month" }), { target: { value: "1" } });
    expect(await screen.findByRole("heading", { name: /February 2027/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Today" }));
    expect(await screen.findByRole("heading", { name: /December 2026/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(await screen.findByRole("heading", { name: /January 2027/ })).toBeInTheDocument();
    expect(pmWorkspaceService.getLeaveWindow).toHaveBeenCalledWith({
      from: "2027-01-01",
      to: "2027-01-31",
    });
  });

  it("keeps the month but resets the client when switching manager, and scopes skills", async () => {
    mockPairedTeam();
    renderDetail();
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Leave" }), { button: 0 });
    await screen.findByRole("option", { name: "Client B" });
    fireEvent.change(screen.getByRole("combobox", { name: "Client" }), {
      target: { value: "Client B" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(await screen.findByRole("heading", { name: /January 2027/ })).toBeInTheDocument();
    let resolveTeam!: (
      value: Awaited<ReturnType<typeof pmWorkspaceService.getLineManagerTeam>>
    ) => void;
    vi.mocked(pmWorkspaceService.getLineManagerTeam).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveTeam = resolve;
        })
    );
    const switcher = screen.getByRole("combobox", { name: "Line Manager" });
    switcher.focus();
    fireEvent.change(switcher, {
      target: { value: "4" },
    });
    expect(screen.getByRole("combobox", { name: "Line Manager" })).toHaveFocus();
    await act(async () =>
      resolveTeam({
        line_manager_id: 4,
        business_today: "2026-12-20",
        results: [
          {
            id: 9,
            name: "Employee A",
            team_name: "Beta",
            seniority: null,
            techs: [],
            clients: [],
            on_leave_today: false,
            balance: null,
          },
        ],
      })
    );
    expect(await screen.findByRole("heading", { name: "Manager B" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /January 2027/ })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Client" })).toHaveValue("all");
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Skills" }), { button: 0 });
    expect((await screen.findAllByText("Python")).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("img", { name: "4 of 5" }).length).toBeGreaterThan(0);
    expect(screen.getByText("Covered")).toBeInTheDocument();
    expect(screen.queryByText(/Hidden skill/)).not.toBeInTheDocument();
    expect(matrixService.matrix).toHaveBeenCalledWith({ albanian_tl: 4, page: 2, page_size: 100 });
    expect(matrixService.matrix).toHaveBeenCalledWith({ italian_tl: 4, page: 2, page_size: 100 });
    expect(screen.getAllByText("Python").length).toBeGreaterThan(0);
  });

  const mockLeaveTab = () => {
    vi.mocked(pmWorkspaceService.getLineManagers).mockResolvedValue({
      business_today: "2026-12-20",
      results: [
        {
          id: 3,
          name: "Manager A",
          team_name: "Alpha",
          balance: { year: 2026, allowance: 20, carry_over: 0, used: 5, pending: 2, remaining: 13 },
        },
      ],
    } as never);
    vi.mocked(pmWorkspaceService.getLineManagerTeam).mockResolvedValue({
      line_manager_id: 3,
      business_today: "2026-12-20",
      results: [
        {
          id: 9,
          name: "Employee A",
          team_name: "Alpha",
          clients: ["Client A"],
          techs: [],
          seniority: "Mid",
          on_leave_today: false,
          balance: { year: 2026, allowance: 20, carry_over: 5, used: 4, pending: 1, remaining: 20 },
        },
      ],
    } as never);
    vi.mocked(pmWorkspaceService.getLeaveWindow).mockResolvedValue({
      from: "2026-12-01",
      to: "2026-12-31",
      business_today: "2026-12-20",
      results: [
        {
          id: 5,
          user_id: 9,
          user_name: "Employee A",
          clients: [],
          days_in_window: 2,
          line_manager_ids: [3],
          start_date: "2026-12-30",
          end_date: "2027-01-03",
          status: "approved",
          request_type: "vacation",
        },
      ],
    } as never);
  };

  it("shows the upcoming leave section and the team leave list columns", async () => {
    mockLeaveTab();
    vi.mocked(leaveService.getPmRequests).mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    } as never);
    renderDetail();
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Leave" }), { button: 0 });

    const upcoming = await screen.findByRole("region", { name: "Upcoming approved leave" });
    expect(
      within(upcoming).getByRole("button", { name: /View balance and full history/i })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "List" }));
    const teamLeave = await screen.findByRole("region", { name: "Team leave" });
    for (const header of ["Person", "Dates", "Days", "Type", "Status", "Balance"]) {
      expect(within(teamLeave).getByRole("columnheader", { name: header })).toBeInTheDocument();
    }
    expect(within(teamLeave).getAllByText("20 of 25").length).toBeGreaterThan(0);
    expect(
      (await within(teamLeave).findAllByRole("button", { name: /Open Employee A/i })).length
    ).toBeGreaterThan(0);
  });

  it("exports the team vacations shown on screen with totals and balances", async () => {
    mockLeaveTab();
    vi.mocked(leaveService.getPmRequests).mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    } as never);
    renderDetail();
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Leave" }), { button: 0 });
    await screen.findByRole("region", { name: "Team leave" });
    fireEvent.click(
      await screen.findByRole("button", { name: /Export manager and team leave CSV \(1\)/i })
    );
    const [filename, csv] = vi.mocked(triggerCsvDownload).mock.calls[0];
    expect(filename).toBe("pm-team-leave-3-2026-12.csv");
    expect(csv.split("\r\n")[0]).toContain(
      "Month,Person,Role,Team,Clients,Start,End,Days in month,Total days,Leave type,Status,Balance left,Balance total"
    );
    expect(csv).toContain(
      "December 2026,Employee A,Employee,,,2026-12-30,2027-01-03,2,Unavailable,Annual leave,Approved,20,25"
    );
  });

  const renderAt = (entry: string | { pathname: string; state: unknown }) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[entry]}>
          <Routes>
            <Route path="/pm/line-managers/:managerId" element={<PmLineManagerDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );
  };

  it("shows the SLA pill from the engagement deadlines", async () => {
    mockPairedTeam();
    vi.mocked(pmMetricsService.getSla).mockResolvedValue({
      line_managers: [
        {
          id: 3,
          breaches: 2,
          waiting: 1,
          due_today: 0,
          types: { leave: { judged: 2 }, overtime: { judged: 0 }, standby: { judged: 0 } },
        },
      ],
      pending_leave_due: [],
    } as never);
    renderAt("/pm/line-managers/3");
    expect(await screen.findByText("SLA breached")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: /Team approvals/ })).toHaveTextContent(
      "SLA breaches (30d)2"
    );
  });

  it("says SLA is unavailable without engagement data", async () => {
    mockPairedTeam();
    vi.mocked(pmMetricsService.getSla).mockRejectedValue(new Error("off"));
    renderAt("/pm/line-managers/3");
    expect(await screen.findByText("SLA unavailable")).toBeInTheDocument();
  });

  it("decides pending leave when the team roster fails to load", async () => {
    mockPairedTeam();
    vi.mocked(pmWorkspaceService.getLineManagerTeam).mockRejectedValue(new Error("Not found"));
    renderAt("/pm/line-managers/3");
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Leave" }), { button: 0 });
    expect(
      (await screen.findAllByRole("button", { name: /Approve leave for Manager A/i })).length
    ).toBeGreaterThan(0);
  });

  it("looks up overlaps in the request's own dates, not the month on screen", async () => {
    mockPairedTeam();
    // The server echoes the window it was asked for.
    vi.mocked(pmWorkspaceService.getLeaveWindow).mockImplementation(async (range) => ({
      ...range,
      business_today: "2026-12-20",
      results: [],
    }));
    vi.mocked(leaveService.getPmRequests).mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [
        {
          id: 8,
          user: 3,
          user_full_name: "Manager A",
          start_date: "2027-03-02",
          end_date: "2027-03-04",
          status: "pending",
          request_type: "vacation",
          days_requested: 3,
        },
      ],
    } as never);
    renderAt("/pm/line-managers/3");
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Leave" }), { button: 0 });
    await screen.findAllByRole("button", { name: /Approve leave for Manager A/i });
    await waitFor(() =>
      expect(pmWorkspaceService.getLeaveWindow).toHaveBeenCalledWith({
        from: "2027-03-02",
        to: "2027-03-04",
      })
    );
    await waitFor(() => expect(screen.queryByText("Overlaps unavailable")).not.toBeInTheDocument());
  });

  it("links the latest shared note to this manager's records", async () => {
    mockPairedTeam();
    vi.spyOn(pmScorecardService, "getLatestNote").mockResolvedValue({
      shared_summary: "Published note",
      title: "Sync",
      recorded_date: "2026-12-10",
    } as never);
    renderAt("/pm/line-managers/3");
    expect(await screen.findByRole("link", { name: /See all records/ })).toHaveAttribute(
      "href",
      "/pm/scorecard?tab=records&manager=3"
    );
    vi.mocked(pmScorecardService.getLatestNote).mockRestore();
  });

  it("links a shared meeting note to this manager's meetings", async () => {
    mockPairedTeam();
    vi.spyOn(pmScorecardService, "getLatestNote").mockResolvedValue({
      kind: "meeting",
      shared_summary: "Published note",
      title: "Sync",
      recorded_date: "2026-12-10",
    } as never);
    renderAt("/pm/line-managers/3");
    expect(await screen.findByRole("link", { name: /See all meetings/ })).toHaveAttribute(
      "href",
      "/pm/meetings?manager=3"
    );
    vi.mocked(pmScorecardService.getLatestNote).mockRestore();
  });

  it("says the shared notes could not be checked when they fail to load", async () => {
    mockPairedTeam();
    vi.spyOn(pmScorecardService, "getLatestNote").mockRejectedValue(new Error("down"));
    renderAt("/pm/line-managers/3");
    expect(
      await screen.findByText("The latest shared meeting or PIP note could not be checked.")
    ).toBeInTheDocument();
    vi.mocked(pmScorecardService.getLatestNote).mockRestore();
  });

  it("goes back to the PM Scorecard view it came from", async () => {
    mockPairedTeam();
    renderAt({
      pathname: "/pm/line-managers/3",
      state: { from: "scorecard", search: "?tab=records&page=2" },
    });
    expect(await screen.findByRole("link", { name: "Back to PM Scorecard" })).toHaveAttribute(
      "href",
      "/pm/scorecard?tab=records&page=2"
    );
  });
});

describe("PmLineManagerDetailPage, back to availability", () => {
  it("hands the period and filters back", async () => {
    const Arrived = () => <p>{JSON.stringify(useLocation().state)}</p>;
    const view = { period: "next_14d", filters: { search: "Arti" } };
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter
          initialEntries={[
            { pathname: "/pm/line-managers/3", state: { from: "availability", view } },
          ]}
        >
          <Routes>
            <Route path="/pm/line-managers/:managerId" element={<PmLineManagerDetailPage />} />
            <Route path="/pm/team-availability" element={<Arrived />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );
    fireEvent.click(await screen.findByRole("link", { name: "Back to Team availability" }));
    expect(screen.getByText(JSON.stringify({ view }))).toBeInTheDocument();
  });
});

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PmEmployeeDrawer } from "./PmEmployeeDrawer";
import { pmMetricsService } from "@/services/pmMetricsService";
import { pmWorkspaceService } from "@/services/pmWorkspaceService";
import { userSkillService } from "@/plugins/skills/services/skillsService";
import { ticketKPIService } from "@/plugins/ticket_kpi/services/ticketKPIService";

vi.mock("@/services/pmWorkspaceService", () => ({
  pmWorkspaceService: { getLeaveWindow: vi.fn(), getLineManagerTeam: vi.fn() },
}));
vi.mock("@/plugins/skills/services/skillsService", () => ({ userSkillService: { list: vi.fn() } }));
vi.mock("@/plugins/ticket_kpi/services/ticketKPIService", () => ({
  ticketKPIService: { getMonthlySummary: vi.fn(), getDashboardYearSummary: vi.fn() },
}));
vi.mock("@/services/pmMetricsService", () => ({
  pmMetricsService: { getTickets: vi.fn(), getOvertimeBands: vi.fn() },
}));

const member = {
  id: 9,
  name: "Employee A",
  team_name: "Alpha",
  seniority: null,
  techs: [],
  clients: [],
  on_leave_today: false,
  balance: null,
};

const pmTicketsEmpty = {
  business_today: "2026-12-20",
  from: "2026-11-21",
  to: "2026-12-20",
  line_managers: [],
  employees: [],
};

describe("PmEmployeeDrawer", () => {
  beforeEach(() => {
    vi.mocked(pmMetricsService.getTickets).mockResolvedValue(pmTicketsEmpty as never);
  });

  it("can open directly to a person's skill ratings", async () => {
    vi.mocked(userSkillService.list).mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [{ id: 1, skill_name: "Python", level: 4 }],
    } as never);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <PmEmployeeDrawer
            member={{
              id: 9,
              name: "Employee A",
              team_name: null,
              seniority: null,
              techs: [],
              clients: [],
              on_leave_today: false,
              balance: null,
            }}
            today="2026-12-20"
            initialTab="skills"
          />
        </MemoryRouter>
      </QueryClientProvider>
    );
    fireEvent.click(screen.getByRole("button", { name: "Employee A" }));
    expect(await screen.findByText("Python")).toBeInTheDocument();
    expect(userSkillService.list).toHaveBeenCalledWith({ user_id: 9, page: 1 });
  });
  it("loads a selected employee through their paired manager roster", async () => {
    vi.mocked(pmWorkspaceService.getLineManagerTeam).mockResolvedValue({
      line_manager_id: 3,
      business_today: "2026-12-20",
      results: [
        {
          id: 9,
          name: "Employee A",
          team_name: "Alpha",
          seniority: null,
          techs: [],
          clients: ["Client A"],
          on_leave_today: false,
          balance: null,
        },
      ],
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <PmEmployeeDrawer
            lookup={{ id: 9, name: "Employee A", managerId: 3 }}
            today="2026-12-20"
          />
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(pmWorkspaceService.getLineManagerTeam).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Employee A" }));
    expect(await screen.findByText("Client A")).toBeInTheDocument();
    expect(pmWorkspaceService.getLineManagerTeam).toHaveBeenCalledWith(3);
  });

  it("does not request employee details if the current roster lookup fails", async () => {
    vi.clearAllMocks();
    vi.mocked(pmWorkspaceService.getLineManagerTeam).mockRejectedValue(new Error("Not found"));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <PmEmployeeDrawer
            lookup={{ id: 9, name: "Employee A", managerId: 3 }}
            today="2026-12-20"
            initialTab="leave"
          />
        </MemoryRouter>
      </QueryClientProvider>
    );
    fireEvent.click(screen.getByRole("button", { name: "Employee A" }));
    expect(await screen.findByText("Employee unavailable")).toBeInTheDocument();
    expect(pmWorkspaceService.getLeaveWindow).not.toHaveBeenCalled();
    expect(ticketKPIService.getMonthlySummary).not.toHaveBeenCalled();
    expect(userSkillService.list).not.toHaveBeenCalled();
  });
  it("opens leave in the selected timeline month", async () => {
    vi.mocked(pmWorkspaceService.getLeaveWindow).mockResolvedValue({ results: [] } as never);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <PmEmployeeDrawer
            member={{
              id: 9,
              name: "Employee A",
              team_name: null,
              seniority: null,
              techs: [],
              clients: [],
              on_leave_today: false,
              balance: null,
            }}
            today="2026-12-20"
            initialTab="leave"
            initialLeaveMonth={{ year: 2025, month: 11 }}
          />
        </MemoryRouter>
      </QueryClientProvider>
    );
    fireEvent.click(screen.getByRole("button", { name: /Employee A/i }));
    expect(await screen.findByText(/No recorded leave/)).toBeInTheDocument();
    expect(pmWorkspaceService.getLeaveWindow).toHaveBeenCalledWith({
      from: "2025-01-01",
      to: "2026-02-04",
    });
  });
  it("opens a scoped employee overview and restores focus on close", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <PmEmployeeDrawer
            member={{
              id: 9,
              name: "Employee A",
              team_name: "Alpha",
              seniority: null,
              techs: [],
              clients: ["Client A"],
              on_leave_today: false,
              balance: null,
            }}
            today="2026-12-20"
          />
        </MemoryRouter>
      </QueryClientProvider>
    );
    const trigger = screen.getByRole("button", { name: /Employee A/i });
    fireEvent.click(trigger);
    expect(await screen.findByRole("dialog", { name: "Employee A" })).toBeInTheDocument();
    expect(screen.getByText("Client A")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(await screen.findByRole("button", { name: /Employee A/i })).toHaveFocus();
  });

  it("shows scoped leave, skills and ticket metrics without private notes", async () => {
    vi.mocked(pmWorkspaceService.getLeaveWindow).mockResolvedValue({
      results: [
        {
          id: 1,
          user_id: 9,
          start_date: "2026-12-20",
          end_date: "2026-12-21",
          request_type: "vacation",
          status: "approved",
          reason: "PRIVATE REASON",
        },
        {
          id: 2,
          user_id: 10,
          start_date: "2026-12-22",
          end_date: "2026-12-22",
          request_type: "vacation",
          status: "approved",
          reason: "OTHER PERSON",
        },
      ],
    } as never);
    vi.mocked(userSkillService.list).mockImplementation(
      async (filters) =>
        ({
          count: 2,
          next: filters?.page === 2 ? null : "?page=2",
          previous: filters?.page === 2 ? "?page=1" : null,
          results:
            filters?.page === 2
              ? [{ id: 2, skill_name: "Testing", level: 3 }]
              : [
                  {
                    id: 1,
                    skill_name: "Python",
                    category_name: "Development",
                    level: 4,
                    notes: "PRIVATE NOTE",
                  },
                ],
        }) as never
    );
    vi.mocked(ticketKPIService.getMonthlySummary).mockResolvedValue({
      data: {
        has_data: true,
        total_tickets: 5,
        closed_tickets: 3,
        open_tickets: 2,
        comparison: { month: "2026-10-01", has_data: true, closed_tickets_delta: -4 },
      },
    } as never);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <PmEmployeeDrawer
            member={{
              id: 9,
              name: "Employee A",
              team_name: "Alpha",
              seniority: null,
              techs: [],
              clients: [],
              on_leave_today: false,
              balance: null,
            }}
            today="2026-12-20"
          />
        </MemoryRouter>
      </QueryClientProvider>
    );
    fireEvent.click(screen.getByRole("button", { name: /Employee A/i }));
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "Overview",
      "Tickets",
      "Leave",
      "Skills",
    ]);
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Leave" }), { button: 0 });
    expect((await screen.findAllByText(/20\/12\/2026/)).length).toBeGreaterThan(0);
    expect(screen.queryByText(/PRIVATE REASON|OTHER PERSON/)).not.toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Skills" }), { button: 0 });
    expect(await screen.findByText("Python")).toBeInTheDocument();
    expect(screen.getByText("Development")).toBeInTheDocument();
    expect(screen.getByText("Page average 4.0/5")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: /Python proficiency/i })).toHaveAttribute(
      "aria-valuenow",
      "4"
    );
    expect(screen.getByText("4/5")).toBeInTheDocument();
    expect(screen.queryByText(/PRIVATE NOTE/)).not.toBeInTheDocument();
    const next = screen.getByRole("button", { name: "Next skills page" });
    next.focus();
    fireEvent.click(next);
    expect(next).toHaveFocus();
    expect(await screen.findByText("Testing")).toBeInTheDocument();
    expect(screen.getByText("3/5")).toBeInTheDocument();
    expect(userSkillService.list).toHaveBeenCalledWith({ user_id: 9, page: 2 });
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Tickets" }), { button: 0 });
    fireEvent.click(await screen.findByRole("button", { name: "Nov 2026" }));
    expect(await screen.findByText("Total")).toBeInTheDocument();
    expect(screen.getByText("5")).toBeInTheDocument();
    expect(ticketKPIService.getMonthlySummary).toHaveBeenCalledWith("2026-11-01", 9, "2026-10-01");
    expect(screen.getByText("-4 vs month before")).toBeInTheDocument();
    vi.mocked(ticketKPIService.getDashboardYearSummary).mockResolvedValue({
      data: { has_data: true, total_tickets: 88, closed_tickets: 80, open_tickets: 8 },
    } as never);
    fireEvent.click(screen.getByRole("button", { name: "Year 2026" }));
    expect(await screen.findByText("88")).toBeInTheDocument();
    expect(ticketKPIService.getDashboardYearSummary).toHaveBeenCalledWith(2026, 9);
  });

  it("recovers from an unavailable later skills page and resets on close", async () => {
    vi.mocked(userSkillService.list).mockImplementation(async (filters) => {
      if (filters?.page === 2) throw new Error("Page unavailable");
      return {
        count: 51,
        next: "?page=2",
        previous: null,
        results: [{ id: 1, skill_name: "Python", level: 4 }],
      } as never;
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <PmEmployeeDrawer
            member={{
              id: 9,
              name: "Employee A",
              team_name: "Alpha",
              seniority: null,
              techs: [],
              clients: [],
              on_leave_today: false,
              balance: null,
            }}
            today="2026-12-20"
          />
        </MemoryRouter>
      </QueryClientProvider>
    );
    fireEvent.click(screen.getByRole("button", { name: /Employee A/i }));
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Skills" }), { button: 0 });
    await screen.findByText(/Python/);
    fireEvent.click(screen.getByRole("button", { name: "Next skills page" }));
    fireEvent.click(await screen.findByRole("button", { name: "Return to first skills page" }));
    expect(await screen.findByText(/Python/)).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(await screen.findByRole("button", { name: /Employee A/i }));
    expect(await screen.findByText(/Python/)).toBeInTheDocument();
  });

  const openTicketsTab = async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <PmEmployeeDrawer member={member} today="2026-12-20" initialTab="tickets" />
        </MemoryRouter>
      </QueryClientProvider>
    );
    fireEvent.click(screen.getByRole("button", { name: /Employee A/i }));
    await screen.findByRole("button", { name: "Last 30 days" });
  };

  it("shows the last-30-days summary with missing months and undated closes", async () => {
    vi.mocked(pmMetricsService.getTickets).mockResolvedValue({
      ...pmTicketsEmpty,
      employees: [
        {
          id: 9,
          resolved: 7,
          sla_breaches: null,
          closed_without_date: 2,
          missing_months: ["2026-11"],
          daily: [
            0, 1, 0, 2, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
            0,
          ],
        },
      ],
    } as never);
    await openTicketsTab();
    expect(await screen.findByText("SLA unknown")).toBeInTheDocument();
    expect(screen.getByText("7")).toBeInTheDocument();
    expect(screen.getByText("No upload for 2026-11")).toBeInTheDocument();
    expect(screen.getByText("2 closed tickets have no closing time")).toBeInTheDocument();
    expect(
      screen.getByText(/Last 30 days: 7 closed tickets\. Busiest day 2026-12-08 with 3 closed\./)
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Open full performance/ })).toHaveAttribute(
      "href",
      "/ticket-kpi/dashboard?user_id=9&month=2026-11"
    );
  });

  it("links to the selected year and keeps the link visible when the 30-day source fails", async () => {
    vi.mocked(pmMetricsService.getTickets).mockRejectedValue(new Error("boom"));
    await openTicketsTab();
    const link = await screen.findByRole("link", { name: /Open full performance/ });
    expect(link).toHaveAttribute("href", "/ticket-kpi/dashboard?user_id=9&month=2026-11");
    fireEvent.click(screen.getByRole("button", { name: "Year 2026" }));
    expect(screen.getByRole("link", { name: /Open full performance/ })).toHaveAttribute(
      "href",
      "/ticket-kpi/dashboard?user_id=9&view=year&year=2026"
    );
  });

  it("compares with the 30 days before only when both are fully uploaded", async () => {
    const row = {
      id: 9,
      resolved: 12,
      sla_breaches: 1,
      closed_without_sla: 9,
      closed_without_date: 0,
      missing_months: [] as string[],
      daily: [5, 7],
      daily_breached: [0, 1],
      previous_resolved: 10,
    };
    vi.mocked(pmMetricsService.getTickets).mockResolvedValue({
      ...pmTicketsEmpty,
      employees: [row],
    } as never);
    await openTicketsTab();
    expect(await screen.findByText("+20%")).toBeInTheDocument();
    expect(screen.getByText(/9 closed tickets have no SLA information/)).toBeInTheDocument();
    expect(screen.getByText("Red bars are days with an SLA breach.")).toBeInTheDocument();
    cleanup();
    vi.mocked(pmMetricsService.getTickets).mockResolvedValue({
      ...pmTicketsEmpty,
      employees: [{ ...row, missing_months: ["2026-12"] }],
    } as never);
    await openTicketsTab();
    expect(await screen.findByText("not comparable")).toBeInTheDocument();
    expect(screen.queryByText("+20%")).not.toBeInTheDocument();
  });

  it("shows the unknown state when there is no ticket upload in the window", async () => {
    vi.mocked(pmMetricsService.getTickets).mockResolvedValue({
      ...pmTicketsEmpty,
      employees: [
        {
          id: 9,
          resolved: null,
          sla_breaches: null,
          closed_without_date: null,
          missing_months: ["2026-11", "2026-12"],
          daily: null,
        },
      ],
    } as never);
    await openTicketsTab();
    expect(await screen.findByText("No ticket upload in the last 30 days")).toBeInTheDocument();
    expect(screen.queryByText("SLA unknown")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Open full performance/ })).toBeInTheDocument();
  });

  it("hides the performance link when the member is outside the PM ticket scope", async () => {
    await openTicketsTab();
    await waitFor(() => expect(pmMetricsService.getTickets).toHaveBeenCalled());
    expect(screen.queryByRole("link", { name: /Open full performance/ })).not.toBeInTheDocument();
  });

  it("shows the balance, upcoming leave and the year's history", async () => {
    vi.mocked(pmWorkspaceService.getLeaveWindow).mockResolvedValue({
      results: [
        {
          id: 1,
          user_id: 9,
          request_type: "leave",
          status: "approved",
          start_date: "2026-03-02",
          end_date: "2026-03-03",
          days_counted: 2,
        },
        {
          id: 2,
          user_id: 9,
          request_type: "leave",
          status: "pending",
          start_date: "2027-01-11",
          end_date: "2027-01-12",
          days_counted: 2,
        },
      ],
    } as never);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <PmEmployeeDrawer
            member={{
              ...member,
              balance: {
                year: 2026,
                allowance: 20,
                carry_over: 2,
                used: 5,
                pending: 2,
                remaining: 15,
              },
            }}
            today="2026-12-20"
            initialTab="leave"
          />
        </MemoryRouter>
      </QueryClientProvider>
    );
    fireEvent.click(screen.getByRole("button", { name: "Employee A" }));
    expect(await screen.findByRole("region", { name: "Annual leave balance" })).toHaveTextContent(
      "2025 carry-over"
    );
    const upcoming = await screen.findByRole("region", { name: "Upcoming leave" });
    expect(upcoming).toHaveTextContent("11/01/2027");
    expect(upcoming).not.toHaveTextContent("02/03/2026");
    const history = screen.getByRole("region", { name: "Leave history · 2026" });
    expect(history).toHaveTextContent("02/03/2026");
    expect(history).toHaveTextContent("Leave");
    expect(history.closest(".overflow-y-auto")).not.toBeNull();
    const dialog = screen.getByRole("dialog");
    const title = document.getElementById(dialog.getAttribute("aria-labelledby") ?? "");
    expect(title?.closest(".overflow-y-auto")).toBeNull();
    expect(pmWorkspaceService.getLeaveWindow).toHaveBeenCalledWith({
      from: "2026-01-01",
      to: "2027-02-04",
    });
  });

  it("keeps Upcoming leave current when opened on a past month", async () => {
    vi.mocked(pmWorkspaceService.getLeaveWindow).mockImplementation(
      async ({ from }) =>
        ({
          results: from.startsWith("2026")
            ? [
                {
                  id: 5,
                  user_id: 9,
                  start_date: "2026-12-28",
                  end_date: "2026-12-29",
                  request_type: "leave",
                  status: "approved",
                },
              ]
            : [],
        }) as never
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <PmEmployeeDrawer
            member={member}
            today="2026-12-20"
            initialTab="leave"
            initialLeaveMonth={{ year: 2025, month: 2 }}
          />
        </MemoryRouter>
      </QueryClientProvider>
    );
    fireEvent.click(screen.getByRole("button", { name: /Employee A/i }));
    const upcoming = await screen.findByRole("region", { name: "Upcoming leave" });
    await waitFor(() => expect(upcoming).toHaveTextContent(/29/));
  });

  it("starts a newly selected tab at the top", async () => {
    vi.mocked(userSkillService.list).mockResolvedValue({ count: 0, results: [] } as never);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <PmEmployeeDrawer member={member} today="2026-12-20" />
        </MemoryRouter>
      </QueryClientProvider>
    );
    fireEvent.click(screen.getByRole("button", { name: "Employee A" }));
    const body = () => screen.getByRole("tabpanel").parentElement!;
    body().scrollTop = 700;
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Skills" }), { button: 0 });
    await waitFor(() => expect(screen.getByRole("tabpanel").id).toContain("skills"));
    expect(body().scrollTop).toBe(0);
  });
});

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PmEmployeeDrawer } from "./PmEmployeeDrawer";
import { pmWorkspaceService } from "@/services/pmWorkspaceService";
import { userSkillService } from "@/plugins/skills/services/skillsService";
import { ticketKPIService } from "@/plugins/ticket_kpi/services/ticketKPIService";

vi.mock("@/services/pmWorkspaceService", () => ({
  pmWorkspaceService: { getLeaveWindow: vi.fn(), getLineManagerTeam: vi.fn() },
}));
vi.mock("@/plugins/skills/services/skillsService", () => ({ userSkillService: { list: vi.fn() } }));
vi.mock("@/plugins/ticket_kpi/services/ticketKPIService", () => ({
  ticketKPIService: { getMonthlySummary: vi.fn() },
}));

describe("PmEmployeeDrawer", () => {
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
        <PmEmployeeDrawer lookup={{ id: 9, name: "Employee A", managerId: 3 }} today="2026-12-20" />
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
        <PmEmployeeDrawer
          lookup={{ id: 9, name: "Employee A", managerId: 3 }}
          today="2026-12-20"
          initialTab="leave"
        />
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
      </QueryClientProvider>
    );
    fireEvent.click(screen.getByRole("button", { name: /Employee A/i }));
    expect(await screen.findByText(/No recorded leave/)).toBeInTheDocument();
    expect(pmWorkspaceService.getLeaveWindow).toHaveBeenCalledWith({
      from: "2025-12-01",
      to: "2025-12-31",
    });
  });
  it("opens a scoped employee overview and restores focus on close", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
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
      data: { has_data: true, total_tickets: 5, closed_tickets: 3, open_tickets: 2 },
    } as never);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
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
      </QueryClientProvider>
    );
    fireEvent.click(screen.getByRole("button", { name: /Employee A/i }));
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Leave" }), { button: 0 });
    expect(await screen.findByText(/20\/12\/2026/)).toBeInTheDocument();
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
    expect(await screen.findByText("Total")).toBeInTheDocument();
    expect(screen.getByText("5")).toBeInTheDocument();
    expect(ticketKPIService.getMonthlySummary).toHaveBeenCalledWith("2026-12-01", 9);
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
});

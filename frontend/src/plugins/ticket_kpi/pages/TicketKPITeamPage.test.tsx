import { describe, it, expect, vi, beforeEach } from "vitest";
import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { TicketKPITeamPage } from "./TicketKPITeamPage";
import * as useTicketKPITeamPage from "./hooks/useTicketKPITeamPage";

const mockNavigate = vi.fn();

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual("react-router-dom");
  return { ...actual, useNavigate: () => mockNavigate };
});

vi.mock("./hooks/useTicketKPITeamPage", () => ({
  useTicketKPITeamPage: vi.fn(),
}));

const exportTicketsMock = vi.hoisted(() => vi.fn());
vi.mock("../services/ticketKPIService", () => ({
  ticketKPIService: { exportTickets: exportTicketsMock },
}));
const downloadMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/download", () => ({ downloadBlobResponse: downloadMock }));

const usePermissionMock = vi.hoisted(() => vi.fn());
vi.mock("@/context/PermissionContext", () => ({
  usePermissions: () => usePermissionMock(),
}));

vi.mock("../components/KPITrendChart", () => ({
  KPITrendChart: () => <div data-testid="trend-chart" />,
}));
vi.mock("../components/TicketKPITeamMemberTable", () => ({
  TicketKPITeamMemberTable: (props: { scope?: string; onImportMember?: unknown }) => (
    <div
      data-testid="member-table"
      data-scope={props.scope}
      data-import={String(Boolean(props.onImportMember))}
    />
  ),
}));
vi.mock("../components/TicketKPITeamYearlyTab", () => ({
  TicketKPITeamYearlyTab: () => <div data-testid="yearly-tab" />,
}));
vi.mock("../components/evidence/TeamDocumentsPanel", () => ({
  TeamDocumentsPanel: ({ month }: { month: string }) => (
    <div data-testid="team-documents">{month}</div>
  ),
}));
type TeamPageData = ReturnType<typeof useTicketKPITeamPage.useTicketKPITeamPage>;
const baseHook: TeamPageData = {
  user: null,
  isTeamLeader: true,
  activeTab: "monthly" as const,
  setActiveTab: vi.fn(),
  selectedMonth: "2024-06-01",
  setSelectedMonth: vi.fn(),
  selectedYear: 2024,
  setSelectedYear: vi.fn(),
  monthOptions: ["2024-06-01", "2024-05-01"],
  yearOptions: [2024, 2023],
  teamSummary: {
    total_tickets: 10,
    members_with_data: 1,
    avg_resolution_hours: 2,
    sla_compliance_pct: 95,
  },
  summaryLoading: false,
  yearlySummary: undefined,
  yearlyLoading: false,
  stats: { total: 10, members: 1, avgRes: 2, sla: 95 },
  yearlyStats: { total: 0, members: 0, avgRes: null, sla: null },
  trendChartData: [],
  yearlyTrendChartData: [],
  members: [],
  yearlyMembers: [],
  lineManagerId: undefined,
  summaryError: false,
};

beforeEach(() => {
  mockNavigate.mockClear();
  usePermissionMock.mockReturnValue({ isAdmin: false, isHR: false, isTeamLeader: false });
});

describe("TicketKPITeamPage", () => {
  it("shows permission denied for non-team-leader", () => {
    vi.mocked(useTicketKPITeamPage.useTicketKPITeamPage).mockReturnValue({
      ...baseHook,
      isTeamLeader: false,
    });
    render(
      <MemoryRouter>
        <TicketKPITeamPage />
      </MemoryRouter>
    );
    expect(screen.getByText("You do not have team leader permissions.")).toBeInTheDocument();
    // Icon-centered shared empty state (IconWell tone well), not bare text.
    expect(document.querySelector("svg.lucide-shield-alert")).not.toBeNull();
  });

  it("denial state guides admins/HR to HR Reports instead of a dead end", () => {
    vi.mocked(usePermissionMock).mockReturnValue({
      ...(usePermissionMock() as object),
      isAdmin: true,
      isHR: false,
    });
    vi.mocked(useTicketKPITeamPage.useTicketKPITeamPage).mockReturnValue({
      ...baseHook,
      isTeamLeader: false,
    });
    render(
      <MemoryRouter>
        <TicketKPITeamPage />
      </MemoryRouter>
    );
    expect(screen.getByText(/reserved for assigned Team Leaders/i)).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /Go to HR Reports/i });
    expect(link.getAttribute("href")).toBe("/hr/reports");
  });

  it("denial state hides the HR Reports shortcut from plain employees", () => {
    vi.mocked(usePermissionMock).mockReturnValue({
      ...(usePermissionMock() as object),
      isAdmin: false,
      isHR: false,
    });
    vi.mocked(useTicketKPITeamPage.useTicketKPITeamPage).mockReturnValue({
      ...baseHook,
      isTeamLeader: false,
    });
    render(
      <MemoryRouter>
        <TicketKPITeamPage />
      </MemoryRouter>
    );
    expect(screen.queryByRole("link", { name: /Go to HR Reports/i })).not.toBeInTheDocument();
  });

  it("shows loading state", () => {
    vi.mocked(useTicketKPITeamPage.useTicketKPITeamPage).mockReturnValue({
      ...baseHook,
      summaryLoading: true,
      teamSummary: undefined,
    });
    render(
      <MemoryRouter>
        <TicketKPITeamPage />
      </MemoryRouter>
    );
    expect(screen.getByText("Loading...")).toBeInTheDocument();
  });

  it("renders dashboard with data", () => {
    vi.mocked(useTicketKPITeamPage.useTicketKPITeamPage).mockReturnValue({
      ...baseHook,
      members: [{ user_id: 1, username: "alice", name: "Alice", total_tickets: 10 }],
    });
    render(
      <MemoryRouter>
        <TicketKPITeamPage />
      </MemoryRouter>
    );
    expect(screen.getByText("Team Performance")).toBeInTheDocument();
    expect(screen.getByText("Export CSV")).toBeInTheDocument();
  });

  it("disables export when no members", () => {
    vi.mocked(useTicketKPITeamPage.useTicketKPITeamPage).mockReturnValue({ ...baseHook });
    render(
      <MemoryRouter>
        <TicketKPITeamPage />
      </MemoryRouter>
    );
    expect(screen.getByText("Export CSV")).toBeDisabled();
  });

  it("renders monthly and yearly tab triggers", () => {
    vi.mocked(useTicketKPITeamPage.useTicketKPITeamPage).mockReturnValue({
      ...baseHook,
      members: [{ user_id: 1, username: "alice", name: "Alice", total_tickets: 10 }],
    });
    render(
      <MemoryRouter>
        <TicketKPITeamPage />
      </MemoryRouter>
    );
    expect(screen.getByRole("tab", { name: "Monthly" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Yearly" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Documents" })).toBeInTheDocument();
  });

  it("hides export button on yearly tab", () => {
    vi.mocked(useTicketKPITeamPage.useTicketKPITeamPage).mockReturnValue({
      ...baseHook,
      activeTab: "yearly",
    });
    render(
      <MemoryRouter>
        <TicketKPITeamPage />
      </MemoryRouter>
    );
    expect(screen.queryByText("Export CSV")).not.toBeInTheDocument();
  });

  it("renders member breakdown inside a GlassCard surface", () => {
    vi.mocked(useTicketKPITeamPage.useTicketKPITeamPage).mockReturnValue(baseHook);
    render(
      <MemoryRouter>
        <TicketKPITeamPage />
      </MemoryRouter>
    );

    expect(screen.getByText("Member Breakdown").closest(".shadow-card")).toBeInTheDocument();
  });

  it("keeps team resolution as an hours value with no progress ratio", () => {
    vi.mocked(useTicketKPITeamPage.useTicketKPITeamPage).mockReturnValue(baseHook);
    render(
      <MemoryRouter>
        <TicketKPITeamPage />
      </MemoryRouter>
    );
    expect(screen.getByText("2h")).toBeInTheDocument();
    expect(screen.queryByTestId("stat-card-progress-fill")).not.toBeInTheDocument();
  });

  it("places the reporting control and CSV export beside the team tabs", () => {
    function usePeriodFixture(): TeamPageData {
      const [activeTab, setActiveTab] = useState<"monthly" | "yearly" | "documents">("monthly");
      return {
        ...baseHook,
        activeTab,
        setActiveTab,
        members: [{ user_id: 7, username: "alice", name: "Alice", total_tickets: 10 }],
      };
    }
    vi.mocked(useTicketKPITeamPage.useTicketKPITeamPage).mockImplementation(usePeriodFixture);
    render(
      <MemoryRouter>
        <TicketKPITeamPage />
      </MemoryRouter>
    );
    const header = within(
      screen.getByRole("heading", { level: 1 }).parentElement!.parentElement!.parentElement!
    );
    expect(header.getByRole("tablist", { name: "Team performance view" })).toBeVisible();
    expect(header.getByRole("combobox", { name: "Reporting month" })).toBeVisible();
    expect(header.getByRole("button", { name: "Export CSV" })).toBeEnabled();
    fireEvent.mouseDown(header.getByRole("tab", { name: "Yearly" }), { button: 0 });
    expect(header.getByRole("combobox", { name: "Reporting year" })).toBeVisible();
    expect(header.queryByRole("button", { name: "Export CSV" })).toBeNull();
    fireEvent.mouseDown(header.getByRole("tab", { name: "Documents" }), { button: 0 });
    expect(header.getByRole("combobox", { name: "Reporting month" })).toBeVisible();
    expect(screen.getByTestId("team-documents")).toHaveTextContent("2024-06-01");
  });

  it("shows ranked known SLA values and keeps unavailable team metrics absent", () => {
    vi.mocked(useTicketKPITeamPage.useTicketKPITeamPage).mockReturnValue({
      ...baseHook,
      stats: { total: 10, members: 2, avgRes: null, sla: null },
      members: [
        { user_id: 7, username: "alice", name: "Alice", total_tickets: 4, sla_compliance_pct: 0 },
        { user_id: 8, username: "bob", name: "Bob", total_tickets: 6, sla_compliance_pct: 96 },
        {
          user_id: 9,
          username: "casey",
          name: "Casey",
          total_tickets: 0,
          sla_compliance_pct: null as unknown as number,
        },
        { user_id: 10, username: "devon", name: "Devon", total_tickets: 0 },
      ],
    });
    render(
      <MemoryRouter>
        <TicketKPITeamPage />
      </MemoryRouter>
    );
    const standings = within(screen.getByText("SLA Standings").closest(".shadow-card")!);
    const ranked = within(standings.getByRole("list", { name: "Highest SLA" }));
    expect(ranked.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Bob6 tickets96%",
      "Alice4 tickets0%",
    ]);
    expect(standings.queryByText("Casey")).toBeNull();
    expect(screen.getAllByText("N/A")).toHaveLength(2);
    expect(screen.queryByText(/p50|p90/i)).toBeNull();
    expect(screen.getByText("2 / 4")).toBeInTheDocument();
    fireEvent.click(standings.getByRole("button", { name: /View profile for Bob/ }));
    expect(mockNavigate).toHaveBeenCalledWith(
      "/ticket-kpi/dashboard?user_id=8&month=2024-06-01",
      undefined
    );
  });

  const renderWith = (overrides: Partial<TeamPageData>) => {
    vi.mocked(useTicketKPITeamPage.useTicketKPITeamPage).mockReturnValue({
      ...baseHook,
      ...overrides,
    });
    render(
      <MemoryRouter>
        <TicketKPITeamPage />
      </MemoryRouter>
    );
  };
  const team = [
    {
      user_id: 7,
      username: "alice",
      name: "Alice",
      total_tickets: 10,
      closed_tickets: 8,
      sla_breached_count: 2,
    },
    { user_id: 9, username: "casey", name: "Casey", total_tickets: 0 },
  ];

  it("shows closed, breached, coverage and month-on-month change, and filters from the strip", () => {
    renderWith({
      members: team,
      trendChartData: [
        { month: "2024-05", tickets: 8, avgHours: 1 },
        { month: "2024-06", tickets: 10, avgHours: 1 },
      ],
    });
    expect(screen.getByText(/8 closed/)).toBeInTheDocument();
    expect(screen.getByText(/2 breached/)).toBeInTheDocument();
    expect(screen.getByText("1 / 2")).toBeInTheDocument();
    expect(screen.getByText("+25% vs last month")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show members with data" }));
    expect(screen.getByTestId("member-table")).toHaveAttribute("data-scope", "with-data");
    fireEvent.click(screen.getByRole("button", { name: "Show members with SLA below 80%" }));
    expect(screen.getByTestId("member-table")).toHaveAttribute("data-scope", "low-sla");
  });

  it("omits the month-on-month change when the previous month is unknown", () => {
    renderWith({ members: team, trendChartData: [{ month: "2024-06", tickets: 10, avgHours: 1 }] });
    expect(screen.queryByText(/vs last month/)).toBeNull();
  });

  it("imports and exports all team tickets for the selected month", async () => {
    exportTicketsMock.mockResolvedValue(new Blob(["x"]));
    renderWith({ members: team });
    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    expect(mockNavigate).toHaveBeenCalledWith("/ticket-kpi/upload");
    fireEvent.click(screen.getByRole("button", { name: "Export tickets" }));
    expect(exportTicketsMock).toHaveBeenCalledWith({ month: "2024-06-01", team: true });
    await vi.waitFor(() =>
      expect(downloadMock).toHaveBeenCalledWith(expect.any(Blob), "team_tickets_2024-06.csv")
    );
  });

  it("gives a Project Manager a read-only view of a Line Manager's team", () => {
    renderWith({
      isTeamLeader: false,
      lineManagerId: 7,
      members: [{ ...team[0], sla_compliance_pct: 90 }, team[1]],
    });
    expect(screen.getByText(/Read-only view of Alice's team/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to Line Manager" })).toHaveAttribute(
      "href",
      "/pm/line-managers/7"
    );
    expect(screen.queryByRole("tab", { name: "Documents" })).toBeNull();
    for (const name of ["Import", "Export tickets", "Export CSV"]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
    expect(screen.getByTestId("member-table")).toHaveAttribute("data-import", "false");
    fireEvent.click(screen.getByRole("button", { name: /View profile for Alice/ }));
    expect(mockNavigate).toHaveBeenCalledWith("/ticket-kpi/dashboard?user_id=7&month=2024-06-01", {
      state: { returnTo: "/pm/line-managers/7" },
    });
  });

  it("reports a refused team instead of showing zeros", () => {
    renderWith({
      isTeamLeader: false,
      lineManagerId: 99,
      summaryError: true,
      teamSummary: undefined,
    });
    expect(screen.getByRole("alert")).toHaveTextContent("Failed to load team performance.");
  });
});

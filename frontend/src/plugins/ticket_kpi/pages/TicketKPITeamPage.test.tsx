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

const usePermissionMock = vi.hoisted(() => vi.fn());
vi.mock("@/context/PermissionContext", () => ({
  usePermissions: () => usePermissionMock(),
}));

vi.mock("../components/KPITrendChart", () => ({
  KPITrendChart: () => <div data-testid="trend-chart" />,
}));
vi.mock("../components/TicketKPITeamMemberTable", () => ({
  TicketKPITeamMemberTable: () => <div data-testid="member-table" />,
}));
vi.mock("../components/TicketKPITeamYearlyTab", () => ({
  TicketKPITeamYearlyTab: () => <div data-testid="yearly-tab" />,
}));
vi.mock("../components/links/AutoMatchReview", () => ({
  AutoMatchReview: () => null,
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
    expect(standings.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Bob96%",
      "Alice0%",
    ]);
    expect(standings.queryByText("Casey")).toBeNull();
    expect(screen.getAllByText("N/A")).toHaveLength(2);
    expect(screen.queryByText(/p50|p90|2\s*\/\s*4/i)).toBeNull();
    fireEvent.click(standings.getByRole("button", { name: /View profile for Bob/ }));
    expect(mockNavigate).toHaveBeenCalledWith("/ticket-kpi/dashboard?user_id=8&month=2024-06-01");
  });
});

import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { TicketKPIDashboardPage } from "./TicketKPIDashboardPage";
import * as useTicketKPIDashboard from "./hooks/useTicketKPIDashboard";

const mockNavigate = vi.fn();
const permissions = { isTeamLeader: false, isHR: false, isProjectManager: false };

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual("react-router-dom");
  return { ...actual, useNavigate: () => mockNavigate };
});

vi.mock("@/context/PermissionContext", () => ({
  usePermissions: () => permissions,
}));

vi.mock("./hooks/useTicketKPIDashboard", () => ({
  useTicketKPIDashboard: vi.fn(),
}));

vi.mock("../components/YearPackDialog", () => ({
  YearPackDialog: () => <div data-testid="year-pack" />,
}));
vi.mock("../components/TicketKPIStats", () => ({
  TicketKPIStats: () => <div data-testid="kpi-stats" />,
}));
vi.mock("../components/KPITrendChart", () => ({
  KPITrendChart: ({
    data,
    onSelectMonth,
  }: {
    data: { slaPct?: number | null }[];
    onSelectMonth?: (month: string) => void;
  }) => (
    <div data-testid="trend-chart">
      {onSelectMonth && (
        <button onClick={() => onSelectMonth("2024-05")}>pick May, SLA {data[0]?.slaPct}</button>
      )}
    </div>
  ),
}));
vi.mock("../components/BreakdownSection", () => ({
  BreakdownSection: () => <div data-testid="breakdown" />,
}));
vi.mock("../components/TicketKPIRecentUploads", () => ({
  TicketKPIRecentUploads: () => <div data-testid="recent-uploads" />,
}));
vi.mock("../components/TicketKPIFieldBreakdowns", () => ({
  TicketKPIFieldBreakdowns: () => <div data-testid="field-breakdowns" />,
}));

vi.mock("../components/evidence/TicketKPIEvidenceSection", () => ({
  TicketKPIEvidenceSection: () => <div data-testid="evidence-section" />,
}));
vi.mock("../components/MemberTicketRecordsTable", () => ({
  MemberTicketRecordsTable: () => <div data-testid="ticket-records" />,
}));
vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1 } }),
}));

const baseHook = {
  selectedMonth: "2024-06",
  setSelectedMonth: vi.fn(),
  viewMode: "month" as const,
  selectedYear: 2024,
  setViewMode: vi.fn(),
  setSelectedYear: vi.fn(),
  isFilteredView: false,
  viewUserId: undefined,
  viewUserDisplayName: undefined,
  kpiLoading: false,
  hasData: true,
  stats: { total: 10, closed: 5, avgRes: 2, sla: 95, p50: 1.5, p90: 4.0, comparison: null },
  trendChartData: [],
  categoryData: undefined,
  breakdownGroup: null,
  breakdownClient: null,
  setBreakdownGroup: vi.fn(),
  setBreakdownClient: vi.fn(),
  batches: [],
  fieldBreakdowns: [],
};

describe("TicketKPIDashboardPage", () => {
  it("renders loading state", () => {
    vi.mocked(useTicketKPIDashboard.useTicketKPIDashboard).mockReturnValue({
      ...baseHook,
      kpiLoading: true,
      hasData: false,
    } as any);
    render(
      <MemoryRouter>
        <TicketKPIDashboardPage />
      </MemoryRouter>
    );
    expect(screen.getByText("Loading...")).toBeInTheDocument();
    expect(document.querySelector('[aria-busy="true"]')).toBeInTheDocument();
  });

  it("renders empty state with upload button", () => {
    vi.mocked(useTicketKPIDashboard.useTicketKPIDashboard).mockReturnValue({
      ...baseHook,
      hasData: false,
    } as any);
    render(
      <MemoryRouter>
        <TicketKPIDashboardPage />
      </MemoryRouter>
    );
    expect(screen.getByText("No ticket data imported yet")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Import Tickets" })[0]);
    expect(mockNavigate).toHaveBeenCalledWith("/ticket-kpi/upload");
  });

  it("renders filtered empty state with back button for TL viewing member", () => {
    vi.mocked(useTicketKPIDashboard.useTicketKPIDashboard).mockReturnValue({
      ...baseHook,
      hasData: false,
      isFilteredView: true,
      viewUserId: 42,
    } as any);
    render(
      <MemoryRouter>
        <TicketKPIDashboardPage />
      </MemoryRouter>
    );
    expect(screen.getByText("No ticket data for this member")).toBeInTheDocument();
    expect(screen.queryByText("Upload Ticket Data")).not.toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Back to Team" })[0]);
    expect(mockNavigate).toHaveBeenCalledWith("/ticket-kpi/team");
  });

  it("allows switching to yearly performance from an empty month", () => {
    vi.mocked(useTicketKPIDashboard.useTicketKPIDashboard).mockReturnValue({
      ...baseHook,
      hasData: false,
    } as any);
    render(
      <MemoryRouter>
        <TicketKPIDashboardPage />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByRole("button", { name: "Yearly" }));
    expect(baseHook.setViewMode).toHaveBeenCalledWith("year");
  });

  it("gives a Project Manager a member's tickets without documents, year pack or team page", () => {
    permissions.isProjectManager = true;
    vi.mocked(useTicketKPIDashboard.useTicketKPIDashboard).mockReturnValue({
      ...baseHook,
      isFilteredView: true,
      viewUserId: 9,
      viewUserDisplayName: "Employee A",
    } as never);
    render(<TicketKPIDashboardPage />, { wrapper: MemoryRouter });
    permissions.isProjectManager = false;
    expect(screen.getByTestId("ticket-records")).toBeInTheDocument();
    expect(screen.queryByTestId("evidence-section")).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Documents" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("year-pack")).not.toBeInTheDocument();
  });

  it("treats a PM who is also a leader as a PM outside their own team", () => {
    permissions.isProjectManager = true;
    permissions.isTeamLeader = true;
    const view = {
      ...baseHook,
      isFilteredView: true,
      viewUserId: 9,
      viewUserDisplayName: "Employee A",
    };
    vi.mocked(useTicketKPIDashboard.useTicketKPIDashboard).mockReturnValue({
      ...view,
      squadMembers: [{ id: 5 }],
    } as never);
    const { unmount } = render(<TicketKPIDashboardPage />, { wrapper: MemoryRouter });
    expect(screen.queryByTestId("year-pack")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Import for member/i })).not.toBeInTheDocument();
    unmount();

    vi.mocked(useTicketKPIDashboard.useTicketKPIDashboard).mockReturnValue({
      ...view,
      squadMembers: [{ id: 9 }],
    } as never);
    render(<TicketKPIDashboardPage />, { wrapper: MemoryRouter });
    permissions.isProjectManager = false;
    permissions.isTeamLeader = false;
    expect(screen.getByTestId("year-pack")).toBeInTheDocument();
    expect(screen.getByTestId("evidence-section")).toBeInTheDocument();
  });

  it("returns a PM to a validated /pm/ origin and ignores unsafe return targets", () => {
    permissions.isProjectManager = true;
    vi.mocked(useTicketKPIDashboard.useTicketKPIDashboard).mockReturnValue({
      ...baseHook,
      isFilteredView: true,
      viewUserId: 9,
      viewUserDisplayName: "Employee A",
    } as never);
    mockNavigate.mockClear();
    const { unmount } = render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: "/ticket-kpi/dashboard",
            search: "?user_id=9",
            state: { returnTo: "/pm/line-managers/9?tab=team" },
          },
        ]}
      >
        <TicketKPIDashboardPage />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByRole("button", { name: /Back to Line Manager/i }));
    expect(mockNavigate).toHaveBeenCalledWith("/pm/line-managers/9?tab=team");
    unmount();

    mockNavigate.mockClear();
    render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: "/ticket-kpi/dashboard",
            search: "?user_id=9",
            state: { returnTo: "/admin/users" },
          },
        ]}
      >
        <TicketKPIDashboardPage />
      </MemoryRouter>
    );
    permissions.isProjectManager = false;
    fireEvent.click(screen.getByRole("button", { name: /Back to Line Managers/i }));
    expect(mockNavigate).toHaveBeenCalledWith("/pm/line-managers");
  });

  it("renders dashboard with data", () => {
    vi.mocked(useTicketKPIDashboard.useTicketKPIDashboard).mockReturnValue({ ...baseHook } as any);
    render(
      <MemoryRouter>
        <TicketKPIDashboardPage />
      </MemoryRouter>
    );
    expect(screen.getByText("My Performance")).toBeInTheDocument();
    expect(screen.getByTestId("kpi-stats")).toBeInTheDocument();
  });

  it("shows filtered title with member name", () => {
    vi.mocked(useTicketKPIDashboard.useTicketKPIDashboard).mockReturnValue({
      ...baseHook,
      isFilteredView: true,
      viewUserId: 42,
      viewUserDisplayName: "Alice Smith",
    } as any);
    render(
      <MemoryRouter>
        <TicketKPIDashboardPage />
      </MemoryRouter>
    );
    expect(screen.getByText("Alice Smith — Performance")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /import/i })).not.toBeInTheDocument();
  });

  it("offers Import Tickets in PageShell actions on own dashboard", () => {
    vi.mocked(useTicketKPIDashboard.useTicketKPIDashboard).mockReturnValue({ ...baseHook } as any);
    render(
      <MemoryRouter>
        <TicketKPIDashboardPage />
      </MemoryRouter>
    );
    expect(screen.getByRole("button", { name: /import tickets/i })).toBeInTheDocument();
  });

  it("passes SLA to the trend and offers month selection in the monthly view only", () => {
    const view = {
      ...baseHook,
      trendData: [{ month: "2024-05", sla_compliance_pct: 90 }],
      trendChartData: [{ month: "2024-05", tickets: 3, avgHours: 1 }],
    };
    vi.mocked(useTicketKPIDashboard.useTicketKPIDashboard).mockReturnValue(view as never);
    const { unmount } = render(<TicketKPIDashboardPage />, { wrapper: MemoryRouter });
    fireEvent.click(screen.getByRole("button", { name: "pick May, SLA 90" }));
    expect(baseHook.setSelectedMonth).toHaveBeenCalledWith("2024-05-01");
    unmount();
    vi.mocked(useTicketKPIDashboard.useTicketKPIDashboard).mockReturnValue({
      ...view,
      viewMode: "year",
    } as never);
    render(<TicketKPIDashboardPage />, { wrapper: MemoryRouter });
    expect(screen.queryByRole("button", { name: /pick May/ })).toBeNull();
  });
});

describe("TicketKPIDashboardPage member header", () => {
  const renderMember = (subject: unknown) => {
    vi.mocked(useTicketKPIDashboard.useTicketKPIDashboard).mockReturnValue({
      ...baseHook,
      isFilteredView: true,
      viewUserId: 5,
      viewUserDisplayName: "Ana Member",
      periodKPI: { subject },
    } as any);
    render(
      <MemoryRouter>
        <TicketKPIDashboardPage />
      </MemoryRouter>
    );
  };

  it("names the member's team and seniority under the title", () => {
    renderMember({ team_name: "Networks", seniority: "Junior" });
    expect(screen.getByText("Networks · Junior")).toBeInTheDocument();
  });

  it("shows no separator when only the team is known", () => {
    renderMember({ team_name: "Networks", seniority: null });
    expect(screen.getByText("Networks")).toBeInTheDocument();
  });
});

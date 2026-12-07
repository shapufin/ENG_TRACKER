import { beforeEach, describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { TicketKPIDashboardPage } from "./TicketKPIDashboardPage";
import * as useTicketKPIDashboard from "./hooks/useTicketKPIDashboard";

const mockNavigate = vi.fn();
const permissions = vi.hoisted(() => vi.fn());

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual("react-router-dom");
  return { ...actual, useNavigate: () => mockNavigate };
});

vi.mock("@/context/PermissionContext", () => ({
  usePermissions: permissions,
}));

vi.mock("./hooks/useTicketKPIDashboard", () => ({
  useTicketKPIDashboard: vi.fn(),
}));

vi.mock("../components/YearPackDialog", () => ({
  YearPackDialog: () => null,
}));
vi.mock("../components/TicketKPIStats", () => ({
  TicketKPIStats: ({ total }: { total: number }) => <div data-testid="kpi-stats">{total}</div>,
}));
vi.mock("../components/KPITrendChart", () => ({
  KPITrendChart: () => <div data-testid="trend-chart" />,
}));
vi.mock("../components/BreakdownSection", () => ({
  BreakdownSection: ({
    onRecordFilter,
  }: {
    onRecordFilter?: (field: "priority", value: string) => void;
  }) =>
    onRecordFilter ? (
      <button onClick={() => onRecordFilter("priority", "High")}>Drill High</button>
    ) : null,
}));
vi.mock("../components/TicketKPIRecentUploads", () => ({
  TicketKPIRecentUploads: () => <div data-testid="recent-uploads" />,
}));
vi.mock("../components/TicketKPIFieldBreakdowns", () => ({
  TicketKPIFieldBreakdowns: () => <div data-testid="field-breakdowns" />,
}));

vi.mock("../components/evidence/TicketKPIEvidenceSection", () => ({
  TicketKPIEvidenceSection: ({ month, userId }: { month: string; userId?: number }) => (
    <div data-testid="evidence-section">{JSON.stringify({ month, userId })}</div>
  ),
}));
vi.mock("../components/MemberTicketRecordsTable", () => ({
  MemberTicketRecordsTable: ({
    month,
    year,
    userId,
    requestedFilter,
    onFilterRequestConsumed,
  }: {
    month?: string;
    year?: number;
    userId?: number;
    requestedFilter?: unknown;
    onFilterRequestConsumed?: () => void;
  }) => (
    <div>
      <div data-testid="ticket-records">
        {JSON.stringify({ month, year, userId, requestedFilter })}
      </div>
      {requestedFilter != null && (
        <button onClick={onFilterRequestConsumed}>Consume request</button>
      )}
    </div>
  ),
}));
vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1 } }),
}));

type DashboardData = ReturnType<typeof useTicketKPIDashboard.useTicketKPIDashboard>;
const baseHook: DashboardData = {
  selectedMonth: "2024-06-01",
  setSelectedMonth: vi.fn(),
  months: 12,
  viewMode: "month",
  selectedYear: 2024,
  setViewMode: vi.fn(),
  setSelectedYear: vi.fn(),
  isFilteredView: false,
  viewUserId: undefined,
  viewUserDisplayName: undefined,
  squadMembers: undefined,
  monthlyKPI: undefined,
  trendData: undefined,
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
  fieldBreakdowns: {},
};

const mockDashboard = vi.mocked(useTicketKPIDashboard.useTicketKPIDashboard);
const squadMembers = [
  { id: 7, name: "Alice" },
  { id: 8, name: "Bob" },
  { id: 9, name: "Casey" },
];
const memberHook = {
  ...baseHook,
  isFilteredView: true,
  viewUserId: 7,
  viewUserDisplayName: "Alice",
  squadMembers,
};
const dashboard = (
  <MemoryRouter>
    <TicketKPIDashboardPage />
  </MemoryRouter>
);

beforeEach(() => {
  mockNavigate.mockClear();
  permissions.mockReturnValue({ isTeamLeader: false });
});

describe("TicketKPIDashboardPage", () => {
  it("renders loading state", () => {
    vi.mocked(useTicketKPIDashboard.useTicketKPIDashboard).mockReturnValue({
      ...baseHook,
      kpiLoading: true,
      hasData: false,
    });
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
    });
    render(
      <MemoryRouter>
        <TicketKPIDashboardPage />
      </MemoryRouter>
    );
    expect(screen.getByText("No ticket data imported yet")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Import Tickets" }).at(-1)!);
    expect(mockNavigate).toHaveBeenCalledWith("/ticket-kpi/upload");
  });

  it("renders filtered empty state with back button for TL viewing member", () => {
    vi.mocked(useTicketKPIDashboard.useTicketKPIDashboard).mockReturnValue({
      ...baseHook,
      hasData: false,
      isFilteredView: true,
      viewUserId: 42,
    });
    render(
      <MemoryRouter>
        <TicketKPIDashboardPage />
      </MemoryRouter>
    );
    expect(screen.getByText("No ticket data for this member")).toBeInTheDocument();
    expect(screen.queryByText("Upload Ticket Data")).not.toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Back to Team" }).at(-1)!);
    expect(mockNavigate).toHaveBeenCalledWith("/ticket-kpi/team");
  });

  it("renders dashboard with data", () => {
    vi.mocked(useTicketKPIDashboard.useTicketKPIDashboard).mockReturnValue({ ...baseHook });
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
    });
    render(
      <MemoryRouter>
        <TicketKPIDashboardPage />
      </MemoryRouter>
    );
    expect(screen.getByText("Alice Smith — Performance")).toBeInTheDocument();
  });

  it("keeps the member name in the title while the member dashboard loads", () => {
    vi.mocked(useTicketKPIDashboard.useTicketKPIDashboard).mockReturnValue({
      ...baseHook,
      isFilteredView: true,
      viewUserId: 42,
      viewUserDisplayName: "Alice Smith",
      kpiLoading: true,
      hasData: false,
    });
    render(
      <MemoryRouter>
        <TicketKPIDashboardPage />
      </MemoryRouter>
    );
    expect(screen.getByText("Alice Smith — Performance")).toBeInTheDocument();
    expect(screen.queryByText("Member Performance")).not.toBeInTheDocument();
  });
  it("keeps monthly reporting and documents when records switch to a year", () => {
    mockDashboard.mockReturnValue({ ...memberHook, viewMode: "year" });
    const { rerender } = render(dashboard);
    const list = within(screen.getByRole("tablist", { name: "Member performance details" }));
    expect(screen.getByTestId("kpi-stats")).toHaveTextContent("10");
    expect(screen.getByTestId("ticket-records")).toHaveTextContent(
      JSON.stringify({ year: 2024, userId: 7 })
    );
    expect(screen.queryByTestId("recent-uploads")).toBeNull();
    fireEvent.keyDown(list.getByRole("tab", { name: "Documents" }), { key: "Enter" });
    expect(list.getByRole("tab", { name: "Documents" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel", { name: "Documents" })).toHaveAttribute(
      "data-state",
      "active"
    );
    expect(screen.getByTestId("evidence-section")).toHaveTextContent(
      JSON.stringify({ month: "2024-06-01", userId: 7 })
    );
    mockDashboard.mockReturnValue(baseHook);
    rerender(
      <MemoryRouter>
        <TicketKPIDashboardPage />
      </MemoryRouter>
    );
    expect(screen.getByTestId("recent-uploads")).toBeInTheDocument();
    expect(screen.getByTestId("evidence-section")).toHaveTextContent(
      JSON.stringify({ month: "2024-06-01" })
    );
  });

  it("focuses the records panel and applies the breakdown request", () => {
    permissions.mockReturnValue({ isTeamLeader: true });
    mockDashboard.mockReturnValue(memberHook as DashboardData);
    render(dashboard);
    const recordsPanel = screen.getByRole("tabpanel", { name: "Ticket Records" });
    recordsPanel.scrollIntoView = vi.fn();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Documents" }), { button: 0 });
    fireEvent.click(screen.getByRole("button", { name: "Drill High" }));
    expect(recordsPanel).toHaveAttribute("data-state", "active");
    expect(recordsPanel).toHaveFocus();
    expect(recordsPanel.scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: "start" });
    expect(screen.getByTestId("ticket-records")).toHaveTextContent(
      JSON.stringify({
        month: "2024-06-01",
        userId: 7,
        requestedFilter: { field: "priority", value: "High", month: "2024-06-01", userId: 7 },
      })
    );
    fireEvent.click(screen.getByRole("button", { name: "Consume request" }));
    expect(screen.getByTestId("ticket-records")).not.toHaveTextContent("requestedFilter");
  });

  it("resets the default tab and discards a pending request when the member changes", () => {
    permissions.mockReturnValue({ isTeamLeader: true });
    mockDashboard.mockReturnValue(memberHook);
    const { rerender } = render(dashboard);
    screen.getByRole("tabpanel", { name: "Ticket Records" }).scrollIntoView = vi.fn();
    fireEvent.click(screen.getByRole("button", { name: "Drill High" }));
    fireEvent.keyDown(screen.getByRole("tab", { name: "Documents" }), { key: "Enter" });
    expect(screen.getByRole("tab", { name: "Documents" })).toHaveAttribute("aria-selected", "true");
    expect(JSON.parse(screen.getByTestId("ticket-records").textContent!)).toEqual({
      month: "2024-06-01",
      userId: 7,
      requestedFilter: { field: "priority", value: "High", month: "2024-06-01", userId: 7 },
    });

    fireEvent.click(screen.getByRole("button", { name: "Next member" }));
    expect(mockNavigate).toHaveBeenCalledWith("/ticket-kpi/dashboard?user_id=8&month=2024-06-01");
    mockDashboard.mockReturnValue({ ...memberHook, viewUserId: 8, viewUserDisplayName: "Bob" });
    rerender(
      <MemoryRouter>
        <TicketKPIDashboardPage />
      </MemoryRouter>
    );

    expect
      .soft(screen.getByRole("tab", { name: "Ticket Records" }))
      .toHaveAttribute("aria-selected", "true");
    expect(JSON.parse(screen.getByTestId("ticket-records").textContent!)).toEqual({
      month: "2024-06-01",
      userId: 8,
    });
  });

  it.each<Partial<DashboardData>>([
    { viewMode: "year" },
    { breakdownGroup: "open" },
    { breakdownClient: 17 },
  ])("does not offer breakdown drilldown for %j", (scope) => {
    mockDashboard.mockReturnValue({ ...memberHook, ...scope });
    render(dashboard);
    expect(screen.queryByRole("button", { name: "Drill High" })).toBeNull();
  });

  it("keeps the stepper mounted and focused while the next member is loading", () => {
    permissions.mockReturnValue({ isTeamLeader: true });
    mockDashboard.mockReturnValue(memberHook as DashboardData);
    const { rerender } = render(dashboard);
    const next = screen.getByRole("button", { name: "Next member" });
    next.focus();
    fireEvent.click(next);
    mockDashboard.mockReturnValue({
      ...memberHook,
      viewUserId: 8,
      viewUserDisplayName: "Bob",
      kpiLoading: true,
      hasData: false,
    });
    rerender(
      <MemoryRouter>
        <TicketKPIDashboardPage />
      </MemoryRouter>
    );
    expect(screen.getByText("Loading...")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next member" })).toBe(next);
    expect(next).toHaveFocus();
    mockDashboard.mockReturnValue({ ...memberHook, viewUserId: 8, viewUserDisplayName: "Bob" });
    rerender(
      <MemoryRouter>
        <TicketKPIDashboardPage />
      </MemoryRouter>
    );
    expect(screen.getByRole("heading", { name: /Bob.*Performance/ })).toBeVisible();
    expect(screen.getByTestId("ticket-records")).toHaveTextContent('"userId":8');
  });
});

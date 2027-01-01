import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { HRReportsPage } from "./HRReportsPage";

const useHRReportManagementMock = vi.fn();
const handleGenerate = vi.fn();

const pdf = vi.hoisted(() => ({ renderPdf: vi.fn(), download: vi.fn(), handleApiError: vi.fn() }));
vi.mock("@/services/exportService", () => ({ exportService: { renderPdf: pdf.renderPdf } }));
vi.mock("@/lib/download", () => ({ downloadBlobResponse: pdf.download }));
vi.mock("@/lib/error-handler", () => ({ handleApiError: pdf.handleApiError }));
vi.mock("@/hooks/useHRReportManagement", () => ({
  useHRReportManagement: (args: unknown) => useHRReportManagementMock(args),
}));
vi.mock("@/components/layout/PageShell", () => ({
  PageShell: ({
    children,
    title,
    actions,
  }: {
    children: React.ReactNode;
    title: string;
    actions?: React.ReactNode;
  }) => (
    <div>
      <h1>{title}</h1>
      {actions}
      {children}
    </div>
  ),
}));

describe("HRReportsPage", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-07-15T10:00:00Z"));
    // The results area renders DataTable, which observes its scroll container.
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
        unobserve() {}
      }
    );
    handleGenerate.mockClear();
    pdf.renderPdf.mockReset();
    pdf.download.mockReset();
    pdf.handleApiError.mockReset();
    pdf.renderPdf.mockResolvedValue({ blob: new Blob(["%PDF"]), filename: "hr-report.pdf" });
    useHRReportManagementMock.mockReset();
    useHRReportManagementMock.mockReturnValue({
      italianTLs: [],
      albanianTLs: [],
      teams: [],
      workspaces: [],
      pendingSections: [],
      failedSections: [],
      detailedData: undefined,
      detailedLoading: false,
      trendReport: undefined,
      leaveList: undefined,
      insightsData: undefined,
      topTeamLeadersData: undefined,
      handleGenerate,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("names pending and failed report sections and lets the user retry", () => {
    useHRReportManagementMock.mockReturnValue({
      italianTLs: [],
      albanianTLs: [],
      teams: [],
      workspaces: [],
      handleGenerate,
      pendingSections: ["Trend"],
      failedSections: ["Insights", "Rankings"],
    });
    render(<HRReportsPage />);
    expect(screen.getByText("Loading Trend…")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Insights, Rankings");
    fireEvent.click(screen.getByRole("button", { name: "Generate" }));
    expect(handleGenerate).toHaveBeenCalledTimes(2);
  });

  it("does not label unavailable personnel as an empty workforce", () => {
    useHRReportManagementMock.mockReturnValue({
      italianTLs: [],
      albanianTLs: [],
      teams: [],
      workspaces: [],
      handleGenerate,
      pendingSections: [],
      failedSections: [],
      detailedError: true,
      insightsData: { standby_hours: 0, leave_utilization: null, overtime_increase: null },
    });
    render(<HRReportsPage />);
    expect(screen.getByRole("alert")).toHaveTextContent("personnel");
    expect(screen.queryByText(/No users found/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Identity Breakdown/i)).not.toBeInTheDocument();
  });

  it("defaults to the current business month", () => {
    render(<HRReportsPage />);
    expect(useHRReportManagementMock).toHaveBeenCalledWith(
      expect.objectContaining({ start: "2026-07-01", end: "2026-07-31" })
    );
    expect(screen.getByRole("button", { name: /Open date range picker/ })).toHaveTextContent(
      "01/07/2026 - 31/07/2026"
    );
  });

  it("runs the report once on first render without a Generate click", () => {
    render(<HRReportsPage />);
    expect(handleGenerate).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("HR Strategic Analysis")).not.toBeInTheDocument();
  });

  it("filters the whole report to a leader clicked in the ranking and re-runs it", () => {
    useHRReportManagementMock.mockReturnValue({
      ...useHRReportManagementMock.getMockImplementation?.(),
      italianTLs: [{ id: 2, full_name: "Andrea Negro", member_count: 5 }],
      albanianTLs: [],
      teams: [],
      workspaces: [],
      pendingSections: [],
      failedSections: [],
      detailedData: undefined,
      detailedLoading: false,
      trendReport: undefined,
      leaveList: undefined,
      insightsData: undefined,
      topTeamLeadersData: [
        { id: 2, rank: 1, name: "Andrea Negro", team_name: "MSC_TEAM", total_hours: 279 },
      ],
      handleGenerate,
    });
    render(<HRReportsPage />);
    expect(handleGenerate).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getAllByRole("button", { name: /Andrea Negro/ })[0]);

    expect(useHRReportManagementMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ selectedItalianTL: "2" })
    );
    expect(screen.getByText("Manager: Andrea Negro")).toBeInTheDocument();
    expect(handleGenerate).toHaveBeenCalledTimes(2);
  });

  it("sends the page's filters to the PDF report and downloads the result", async () => {
    render(<HRReportsPage />);
    fireEvent.pointerDown(screen.getByRole("button", { name: /Export/ }), {
      button: 0,
      ctrlKey: false,
    });
    fireEvent.click(screen.getByRole("menuitem", { name: /PDF report/ }));
    await screen.findByRole("dialog");
    expect(screen.getByText("Manager: All")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Export" }));

    await waitFor(() => expect(pdf.download).toHaveBeenCalled());
    expect(pdf.renderPdf).toHaveBeenCalledWith("hr.report", {
      start_date: "2026-07-01",
      end_date: "2026-07-31",
      italian_tl_ids: undefined,
      albanian_tl_ids: undefined,
      workspace_ids: undefined,
      team_ids: undefined,
    });
    expect(pdf.download).toHaveBeenCalledWith(expect.any(Blob), "hr-report.pdf");
  });
});

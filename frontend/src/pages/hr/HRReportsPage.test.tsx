import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { HRReportsPage } from "./HRReportsPage";

const useHRReportManagementMock = vi.fn();
const handleGenerate = vi.fn();

const pdf = vi.hoisted(() => ({ renderPdf: vi.fn(), download: vi.fn(), handleApiError: vi.fn() }));
vi.mock("@/services/exportService", () => ({ exportService: { renderPdf: pdf.renderPdf } }));
vi.mock("@/lib/download", () => ({ downloadBlobResponse: pdf.download }));
vi.mock("@/lib/error-handler", () => ({ handleApiError: pdf.handleApiError }));
vi.mock("./components/HRReportActionBar", () => ({
  HRReportActionBar: (props: {
    exportDialogOpen: boolean;
    onExportTypeChange: (type: string) => void;
    onExportDialogOpenChange: (open: boolean) => void;
    onExport: () => void;
  }) => (
    <div>
      <button onClick={() => props.onExportTypeChange("pdf")}>pick pdf</button>
      <button onClick={() => props.onExportDialogOpenChange(true)}>open dialog</button>
      <button onClick={props.onExport}>run export</button>
      <span data-testid="dialog-open">{String(props.exportDialogOpen)}</span>
    </div>
  ),
}));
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
      summaryLoading: false,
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
      summaryLoading: false,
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

  const pickPdf = () => {
    fireEvent.click(screen.getByRole("button", { name: "pick pdf" }));
    fireEvent.click(screen.getByRole("button", { name: "run export" }));
  };

  it("sends the page's filters to the PDF report and downloads the result", async () => {
    render(<HRReportsPage />);
    pickPdf();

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
    expect(screen.getByTestId("dialog-open")).toHaveTextContent("false");
  });

  it("reports the error and downloads nothing when the PDF cannot be made", async () => {
    const failure = new Error("PDF service is busy or unavailable, try again in a minute");
    pdf.renderPdf.mockRejectedValue(failure);
    render(<HRReportsPage />);
    pickPdf();

    await waitFor(() => expect(pdf.handleApiError).toHaveBeenCalled());
    expect(pdf.handleApiError.mock.calls[0][0]).toBe(failure);
    expect(pdf.download).not.toHaveBeenCalled();
  });
});

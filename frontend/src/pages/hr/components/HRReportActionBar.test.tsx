import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { HRReportActionBar } from "./HRReportActionBar";

const openMenu = () => {
  const trigger = screen.getByRole("button", { name: /Export/ });
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
};

const baseProps = {
  exportDialogOpen: false,
  onExportDialogOpenChange: vi.fn(),
  exportType: "ot-standby" as const,
  onExportTypeChange: vi.fn(),
  exportStatus: "approved" as const,
  onExportStatusChange: vi.fn(),
  exportLoading: false,
  onExport: vi.fn(),
  start: "2024-01-01",
  end: "2024-01-31",
  selectedItalianTL: "all",
  selectedAlbanianTL: "none",
  selectedWorkspace: "all",
  italianTLs: [{ id: 1, full_name: "Mario", member_count: 5 }],
  albanianTLs: [{ id: 2, full_name: "Bledi", member_count: 3 }],
  workspaces: [{ id: 7, name: "Tirana Hub" }],
};

describe("HRReportActionBar", () => {
  it("opens export dropdown and renders all 4 export options", () => {
    render(<HRReportActionBar {...baseProps} />);
    openMenu();
    expect(screen.getByText("Export by Work Date")).toBeInTheDocument();
    expect(screen.getByText("Export Pending (by Work Date)")).toBeInTheDocument();
    expect(screen.getByText("Export Leave")).toBeInTheDocument();
    expect(screen.getByText("Export by Payroll Period")).toBeInTheDocument();
  });

  it("lists the PDF report beside the Excel exports and selects it", () => {
    const onExportTypeChange = vi.fn();
    const onExportDialogOpenChange = vi.fn();
    render(
      <HRReportActionBar
        {...baseProps}
        onExportTypeChange={onExportTypeChange}
        onExportDialogOpenChange={onExportDialogOpenChange}
      />
    );
    openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: /PDF report/ }));
    expect(onExportTypeChange).toHaveBeenCalledWith("pdf");
    expect(onExportDialogOpenChange).toHaveBeenCalledWith(true);
  });

  it("titles the dialog for the PDF report", () => {
    render(<HRReportActionBar {...baseProps} exportDialogOpen={true} exportType="pdf" />);
    expect(screen.getByRole("heading", { name: "Export PDF report" })).toBeInTheDocument();
  });

  it("opens export dialog and exports", () => {
    const onExport = vi.fn();
    render(<HRReportActionBar {...baseProps} exportDialogOpen={true} onExport={onExport} />);
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    expect(onExport).toHaveBeenCalled();
  });

  it("shows leave export dialog", () => {
    render(<HRReportActionBar {...baseProps} exportDialogOpen={true} exportType="leave" />);
    expect(screen.getByRole("heading", { name: "Export Leave" })).toBeInTheDocument();
  });

  it("shows pending export dialog", () => {
    render(
      <HRReportActionBar
        {...baseProps}
        exportDialogOpen={true}
        exportType="ot-standby"
        exportStatus="pending"
      />
    );
    expect(
      screen.getByRole("heading", { name: "Export Pending (by Work Date)" })
    ).toBeInTheDocument();
    expect(screen.getByText(/Pending only/)).toBeInTheDocument();
  });

  it("renders export dialog with specific TLs and resolved workspace name", () => {
    render(
      <HRReportActionBar
        {...baseProps}
        exportDialogOpen={true}
        exportType="ot-standby"
        selectedItalianTL="1"
        selectedAlbanianTL="2"
        selectedWorkspace="7"
      />
    );
    expect(screen.getByText(/^Manager: Mario/)).toBeInTheDocument();
    expect(screen.getByText(/Line Manager: Bledi/)).toBeInTheDocument();
    expect(screen.getByText(/Workspace: Tirana Hub/)).toBeInTheDocument();
  });

  it("lists the selected team in the export dialog summary", () => {
    render(
      <HRReportActionBar
        {...baseProps}
        exportDialogOpen={true}
        selectedTeam="3"
        teams={[{ id: 3, name: "Filter Team" }]}
      />
    );
    expect(screen.getByText(/Team: Filter Team/)).toBeInTheDocument();
  });

  it("shows every team when none is selected", () => {
    render(<HRReportActionBar {...baseProps} exportDialogOpen={true} />);
    expect(screen.getByText(/Team: All/)).toBeInTheDocument();
  });

  it("renders export dialog with unknown TL fallback", () => {
    render(
      <HRReportActionBar
        {...baseProps}
        exportDialogOpen={true}
        selectedItalianTL="99"
        selectedAlbanianTL="99"
      />
    );
    expect(screen.getByText(/^Manager: 99/)).toBeInTheDocument();
    expect(screen.getByText(/Line Manager: 99/)).toBeInTheDocument();
  });

  it("cancels export dialog", () => {
    const onExportDialogOpenChange = vi.fn();
    render(
      <HRReportActionBar
        {...baseProps}
        exportDialogOpen={true}
        onExportDialogOpenChange={onExportDialogOpenChange}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /Cancel/ }));
    expect(onExportDialogOpenChange).toHaveBeenCalledWith(false);
  });

  it("triggers export OT & Standby dialog with approved status", () => {
    const onExportTypeChange = vi.fn();
    const onExportStatusChange = vi.fn();
    const onExportDialogOpenChange = vi.fn();
    render(
      <HRReportActionBar
        {...baseProps}
        onExportTypeChange={onExportTypeChange}
        onExportStatusChange={onExportStatusChange}
        onExportDialogOpenChange={onExportDialogOpenChange}
      />
    );
    openMenu();
    fireEvent.click(screen.getByText("Export by Work Date"));
    expect(onExportTypeChange).toHaveBeenCalledWith("ot-standby");
    expect(onExportStatusChange).toHaveBeenCalledWith("approved");
    expect(onExportDialogOpenChange).toHaveBeenCalledWith(true);
  });

  it("triggers export Pending dialog with pending status", () => {
    const onExportTypeChange = vi.fn();
    const onExportStatusChange = vi.fn();
    const onExportDialogOpenChange = vi.fn();
    render(
      <HRReportActionBar
        {...baseProps}
        onExportTypeChange={onExportTypeChange}
        onExportStatusChange={onExportStatusChange}
        onExportDialogOpenChange={onExportDialogOpenChange}
      />
    );
    openMenu();
    fireEvent.click(screen.getByText("Export Pending (by Work Date)"));
    expect(onExportTypeChange).toHaveBeenCalledWith("ot-standby");
    expect(onExportStatusChange).toHaveBeenCalledWith("pending");
    expect(onExportDialogOpenChange).toHaveBeenCalledWith(true);
  });

  it("triggers export Leave dialog", () => {
    const onExportTypeChange = vi.fn();
    const onExportStatusChange = vi.fn();
    const onExportDialogOpenChange = vi.fn();
    render(
      <HRReportActionBar
        {...baseProps}
        onExportTypeChange={onExportTypeChange}
        onExportStatusChange={onExportStatusChange}
        onExportDialogOpenChange={onExportDialogOpenChange}
      />
    );
    openMenu();
    fireEvent.click(screen.getByText("Export Leave"));
    expect(onExportTypeChange).toHaveBeenCalledWith("leave");
    expect(onExportStatusChange).toHaveBeenCalledWith("approved");
    expect(onExportDialogOpenChange).toHaveBeenCalledWith(true);
  });

  it("triggers Export by Payroll Period dialog with processing-period mode", () => {
    const onExportTypeChange = vi.fn();
    const onExportStatusChange = vi.fn();
    const onExportDialogOpenChange = vi.fn();
    render(
      <HRReportActionBar
        {...baseProps}
        onExportTypeChange={onExportTypeChange}
        onExportStatusChange={onExportStatusChange}
        onExportDialogOpenChange={onExportDialogOpenChange}
      />
    );
    openMenu();
    fireEvent.click(screen.getByText("Export by Payroll Period"));
    expect(onExportTypeChange).toHaveBeenCalledWith("payroll");
    expect(onExportStatusChange).toHaveBeenCalledWith("approved");
    expect(onExportDialogOpenChange).toHaveBeenCalledWith(true);
  });

  it("shows payroll export dialog with processing-period description", () => {
    render(<HRReportActionBar {...baseProps} exportDialogOpen={true} exportType="payroll" />);
    expect(screen.getByRole("heading", { name: "Export by Payroll Period" })).toBeInTheDocument();
    expect(screen.getByText(/carryover-aware/i)).toBeInTheDocument();
  });
});

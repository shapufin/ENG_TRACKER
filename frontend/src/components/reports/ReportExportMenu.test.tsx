import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ReportExportMenu } from "./ReportExportMenu";
import { reportService } from "@/services/reportService";
import { exportService } from "@/services/exportService";
import { downloadBlobResponse } from "@/lib/download";
import { handleApiError } from "@/lib/error-handler";

vi.mock("@/services/reportService", () => ({
  reportService: {
    exportOTStandby: vi.fn(),
    exportPayrollOTStandby: vi.fn(),
    exportLeave: vi.fn(),
  },
}));
vi.mock("@/services/exportService", () => ({ exportService: { renderPdf: vi.fn() } }));
vi.mock("@/lib/download", () => ({ downloadBlobResponse: vi.fn() }));
vi.mock("@/lib/error-handler", () => ({ handleApiError: vi.fn() }));

const svc = vi.mocked(reportService);
const renderPdf = vi.mocked(exportService.renderPdf);
const dates = { start: "2026-07-01", end: "2026-07-31" };
const team = { ...dates, filters: { team_only: true }, editableDates: true };

const openMenu = () =>
  fireEvent.pointerDown(screen.getByRole("button", { name: /Export/ }), {
    button: 0,
    ctrlKey: false,
  });
const choose = async (item: RegExp) => {
  openMenu();
  fireEvent.click(screen.getByRole("menuitem", { name: item }));
  return screen.findByRole("dialog");
};
const confirm = () => fireEvent.click(screen.getByRole("button", { name: "Export" }));
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

beforeEach(() => {
  vi.clearAllMocks();
  svc.exportOTStandby.mockResolvedValue(new Blob());
  svc.exportPayrollOTStandby.mockResolvedValue(new Blob());
  svc.exportLeave.mockResolvedValue(new Blob());
  renderPdf.mockResolvedValue({ blob: new Blob(), filename: "hr-report.pdf" });
});

const CASES = [
  {
    item: /Export by Work Date/,
    title: "Export by Work Date",
    call: () => svc.exportOTStandby,
    extra: { status: "approved" },
    file: /^ot_standby_export_.*\.xlsx$/,
  },
  {
    item: /Export by Payroll Period/,
    title: "Export by Payroll Period",
    call: () => svc.exportPayrollOTStandby,
    extra: { status: "approved" },
    file: /^ot_standby_payroll_export_.*\.xlsx$/,
  },
  {
    item: /Export Pending/,
    title: "Export Pending (by Work Date)",
    call: () => svc.exportOTStandby,
    extra: { status: "pending" },
    file: /^ot_standby_pending_export_.*\.xlsx$/,
  },
  {
    item: /Export Leave/,
    title: "Export Leave",
    call: () => svc.exportLeave,
    extra: {},
    file: /^leave_export_.*\.xlsx$/,
  },
];

describe("ReportExportMenu", () => {
  it.each(CASES)("$title sends one request and leaves the page usable", async (c) => {
    render(<ReportExportMenu {...dates} filters={{ team_ids: "3" }} />);
    await choose(c.item);
    expect(screen.getByRole("heading", { name: c.title })).toBeInTheDocument();
    confirm();
    await closed();

    expect(c.call()).toHaveBeenCalledTimes(1);
    expect(c.call()).toHaveBeenCalledWith({
      start_date: dates.start,
      end_date: dates.end,
      team_ids: "3",
      ...c.extra,
    });
    expect(vi.mocked(downloadBlobResponse).mock.calls[0][1]).toMatch(c.file);
    expect(document.body.style.pointerEvents).not.toBe("none");
    await choose(c.item);
  });

  it.each(CASES)("keeps $title inside the team", async (c) => {
    render(<ReportExportMenu {...team} />);
    await choose(c.item);
    confirm();
    await closed();
    expect(c.call()).toHaveBeenCalledWith(expect.objectContaining({ team_only: true }));
    expect(vi.mocked(downloadBlobResponse).mock.calls[0][1]).toMatch(/^team_/);
  });

  it("makes the PDF report with the same filters", async () => {
    render(<ReportExportMenu {...team} />);
    await choose(/PDF report/);
    confirm();
    await closed();
    expect(renderPdf).toHaveBeenCalledWith("hr.report", {
      start_date: dates.start,
      end_date: dates.end,
      team_only: true,
    });
    expect(downloadBlobResponse).toHaveBeenCalledWith(expect.any(Blob), "hr-report.pdf");
  });

  it("needs both dates for a PDF but not for Excel", async () => {
    render(<ReportExportMenu {...team} start="" end="" />);
    await choose(/PDF report/);
    expect(screen.getByText(/needs a start and an end date/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Export" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await closed();

    await choose(/Export Leave/);
    confirm();
    await closed();
    expect(svc.exportLeave).toHaveBeenCalledWith({
      start_date: undefined,
      end_date: undefined,
      team_only: true,
    });
  });

  it("keeps the dialog open after a failure so the export can be retried", async () => {
    const failure = new Error("busy");
    svc.exportLeave.mockRejectedValueOnce(failure);
    render(<ReportExportMenu {...dates} />);
    await choose(/Export Leave/);
    confirm();
    await waitFor(() => expect(handleApiError).toHaveBeenCalledWith(failure));
    expect(downloadBlobResponse).not.toHaveBeenCalled();

    await waitFor(() => expect(screen.getByRole("button", { name: "Export" })).toBeEnabled());
    confirm();
    await closed();
    expect(svc.exportLeave).toHaveBeenCalledTimes(2);
  });

  it("shows the caller's filter summary, and a date picker only when dates are editable", async () => {
    const { unmount } = render(
      <ReportExportMenu {...dates} summary={<li>Team: Filter Team</li>} />
    );
    await choose(/Export Leave/);
    expect(screen.getByText("Team: Filter Team")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Export date range" })).not.toBeInTheDocument();
    unmount();

    render(<ReportExportMenu {...team} />);
    await choose(/Export Leave/);
    expect(screen.getByRole("button", { name: "Export date range" })).toBeInTheDocument();
    expect(screen.getByText(/Your team, plus records you approved\./)).toBeInTheDocument();
  });

  it("leaves a newly opened dialog alone when a cancelled export finishes", async () => {
    let finishFirst: (blob: Blob) => void = () => {};
    svc.exportLeave.mockReturnValueOnce(new Promise<Blob>((resolve) => (finishFirst = resolve)));
    render(<ReportExportMenu {...team} />);
    await choose(/Export Leave/);
    confirm();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await closed();

    await choose(/Export Pending/);
    expect(screen.getByRole("button", { name: "Export" })).toBeEnabled();
    finishFirst(new Blob());
    await waitFor(() => expect(downloadBlobResponse).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});

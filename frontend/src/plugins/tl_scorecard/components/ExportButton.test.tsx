import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ExportButton } from "./ExportButton";
import { tlScorecardService } from "../services/tlScorecardService";
import { downloadBlobResponse } from "@/lib/download";
import { exportService } from "@/services/exportService";

vi.mock("../services/tlScorecardService", () => ({
  tlScorecardService: { exportSummary: vi.fn() },
}));
vi.mock("@/services/exportService", () => ({ exportService: { renderPdf: vi.fn() } }));

vi.mock("@/lib/download", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/download")>()),
  downloadBlobResponse: vi.fn(),
}));

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const exportSummary = vi.mocked(tlScorecardService.exportSummary);

const openTrigger = (button: HTMLElement) =>
  fireEvent.pointerDown(button, { button: 0, ctrlKey: false });

describe("ExportButton", () => {
  it("exports the Excel workbook from the menu for the viewed month", async () => {
    exportSummary.mockResolvedValue({ data: new Blob() } as never);
    render(<ExportButton month="2026-10-01" />);
    openTrigger(screen.getByRole("button", { name: "Export Summary" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Excel — this month" }));
    await waitFor(() =>
      expect(exportSummary).toHaveBeenCalledWith("2026-10-01", undefined, "xlsx", "month")
    );
    expect(downloadBlobResponse).toHaveBeenCalled();
  });

  it("exports the PDF report from the menu", async () => {
    vi.mocked(exportService.renderPdf).mockResolvedValue({
      blob: new Blob(),
      filename: "month.pdf",
    });
    render(<ExportButton month="2026-10-01" leaderId={7} />);
    openTrigger(screen.getByRole("button", { name: "Export Summary" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "PDF report — this month" }));
    await waitFor(() =>
      expect(exportService.renderPdf).toHaveBeenCalledWith("tl_scorecard.report", {
        month: "2026-10-01",
        leader_id: 7,
        scope: "month",
      })
    );
  });

  it.each(["xlsx", "pdf"])("uses the reporting year for %s annual exports", async (format) => {
    exportSummary.mockResolvedValue({ data: new Blob() } as never);
    vi.mocked(exportService.renderPdf).mockResolvedValue({
      blob: new Blob(),
      filename: "report.pdf",
    });
    render(<ExportButton month="2026-10-01" year={2025} leaderId={7} />);
    openTrigger(screen.getByRole("button", { name: "Export Summary" }));
    fireEvent.click(
      await screen.findByRole("menuitem", {
        name: format === "xlsx" ? "Excel — full year" : "PDF report — full year",
      })
    );
    await waitFor(() => {
      if (format === "xlsx")
        expect(exportSummary).toHaveBeenCalledWith("2025-01-01", 7, "xlsx", "year");
      else
        expect(exportService.renderPdf).toHaveBeenCalledWith("tl_scorecard.report", {
          month: "2025-01-01",
          leader_id: 7,
          scope: "year",
        });
    });
  });

  it.each([
    ["Excel — full year", "xlsx"],
    ["PDF report — full year", "pdf"],
  ])("exports %s for the whole year of the viewed month", async (label, format) => {
    exportSummary.mockResolvedValue({ data: new Blob() } as never);
    vi.mocked(exportService.renderPdf).mockResolvedValue({
      blob: new Blob(),
      filename: "tl-scorecard-year-2026.pdf",
    });
    render(<ExportButton month="2026-10-01" leaderId={7} />);
    openTrigger(screen.getByRole("button", { name: "Export Summary" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: label }));
    await waitFor(() => {
      if (format === "pdf") {
        expect(exportService.renderPdf).toHaveBeenCalledWith("tl_scorecard.report", {
          month: "2026-10-01",
          leader_id: 7,
          scope: "year",
        });
      } else {
        expect(exportSummary).toHaveBeenCalledWith("2026-10-01", 7, format, "year");
      }
      expect(downloadBlobResponse).toHaveBeenCalledWith(
        expect.anything(),
        `tl-scorecard-year-2026.${format}`
      );
    });
  });

  it("renders an icon-only toolbar button that opens the same menu", async () => {
    vi.mocked(exportService.renderPdf).mockResolvedValue({
      blob: new Blob(),
      filename: "month.pdf",
    });
    render(<ExportButton month="2026-10-01" iconOnly />);
    const button = screen.getByRole("button", { name: "Export summary" });
    expect(button).toHaveAttribute("title", "Export summary");
    openTrigger(button);
    fireEvent.click(await screen.findByRole("menuitem", { name: "PDF report — this month" }));
    await waitFor(() =>
      expect(exportService.renderPdf).toHaveBeenCalledWith("tl_scorecard.report", {
        month: "2026-10-01",
        leader_id: undefined,
        scope: "month",
      })
    );
  });

  it("names the download after the server's Content-Disposition filename", async () => {
    vi.mocked(exportService.renderPdf).mockResolvedValue({
      blob: new Blob(),
      filename: "tl_scorecard_lead_2026-10.pdf",
    });
    render(<ExportButton month="2026-10-01" />);
    openTrigger(screen.getByRole("button", { name: "Export Summary" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "PDF report — this month" }));
    await waitFor(() =>
      expect(downloadBlobResponse).toHaveBeenCalledWith(
        expect.anything(),
        "tl_scorecard_lead_2026-10.pdf"
      )
    );
  });
});

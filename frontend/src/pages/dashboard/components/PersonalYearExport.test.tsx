import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PersonalYearExport } from "./PersonalYearExport";
import { downloadPersonalYearExport } from "@/services/personalYearExportService";

vi.mock("@/services/personalYearExportService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/personalYearExportService")>()),
  downloadPersonalYearExport: vi.fn(),
}));

const download = vi.mocked(downloadPersonalYearExport);

describe("PersonalYearExport", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    HTMLElement.prototype.scrollIntoView = vi.fn();
  });

  it("requests the PDF and XLSX files for the selected year", async () => {
    download.mockResolvedValue({
      hasRecords: true,
      hasAvailableSections: true,
      hasUnavailableSections: false,
    });
    render(<PersonalYearExport />);

    fireEvent.click(screen.getByRole("button", { name: "Download PDF" }));
    await waitFor(() => expect(download).toHaveBeenLastCalledWith(expect.any(Number), "pdf"));
    fireEvent.click(screen.getByRole("button", { name: "Download XLSX" }));
    await waitFor(() => expect(download).toHaveBeenLastCalledWith(expect.any(Number), "xlsx"));
  });

  it("downloads the selected business year and announces completion", async () => {
    download.mockResolvedValue({
      hasRecords: true,
      hasAvailableSections: true,
      hasUnavailableSections: false,
    });
    render(<PersonalYearExport />);

    fireEvent.click(screen.getByRole("combobox", { name: "Reporting year" }));
    fireEvent.click(await screen.findByRole("option", { name: "2025" }));
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("combobox", { name: "Reporting year" }))
    );
    const downloadButton = screen.getByRole("button", { name: "Download ZIP" });
    downloadButton.focus();
    fireEvent.click(downloadButton);

    await waitFor(() => expect(download).toHaveBeenCalledWith(2025, "zip"));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Your annual records download is ready."
    );
    expect(document.activeElement).toBe(downloadButton);
  });

  it("blocks repeated downloads and keeps focus while a download is pending", async () => {
    let finishDownload: (() => void) | undefined;
    download.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishDownload = () =>
            resolve({
              hasRecords: true,
              hasAvailableSections: true,
              hasUnavailableSections: false,
            });
        })
    );
    render(<PersonalYearExport />);

    const zipButton = screen.getByRole("button", { name: "Download ZIP" });
    zipButton.focus();
    fireEvent.click(zipButton);

    expect(await screen.findByRole("status")).toHaveTextContent("Preparing your annual records");
    expect(screen.getByRole("button", { name: "Download ZIP" })).toHaveAttribute(
      "aria-disabled",
      "true"
    );
    expect(screen.getByRole("button", { name: "Download ZIP" })).toHaveAttribute(
      "aria-busy",
      "true"
    );
    expect(screen.getByRole("button", { name: "Download PDF" })).toHaveAttribute(
      "aria-disabled",
      "true"
    );
    expect(screen.getByRole("button", { name: "Download XLSX" })).toHaveAttribute(
      "aria-disabled",
      "true"
    );
    expect(document.activeElement).toBe(zipButton);

    fireEvent.click(screen.getByRole("button", { name: "Download PDF" }));
    expect(download).toHaveBeenCalledTimes(1);

    finishDownload?.();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Download ZIP" })).toHaveAttribute(
        "aria-disabled",
        "false"
      )
    );
    expect(screen.getByRole("button", { name: "Download ZIP" })).toHaveAttribute(
      "aria-busy",
      "false"
    );
    expect(document.activeElement).toBe(zipButton);
  });

  it("uses the current business year as year to date, including after New Year", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2027-01-01T10:00:00Z"));
      render(<PersonalYearExport />);

      expect(screen.getByRole("combobox", { name: "Reporting year" })).toHaveTextContent(
        "2027 (year to date)"
      );
      fireEvent.click(screen.getByRole("combobox", { name: "Reporting year" }));
      expect(screen.getByRole("option", { name: "2027 (year to date)" })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("downloads the new business year when the clock rolls over while mounted", async () => {
    download.mockResolvedValue({
      hasRecords: true,
      hasAvailableSections: true,
      hasUnavailableSections: false,
    });
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-12-31T22:30:00Z"));
      render(<PersonalYearExport />);

      vi.setSystemTime(new Date("2027-01-01T00:05:00Z"));
      fireEvent.click(screen.getByRole("button", { name: "Download PDF" }));

      await waitFor(() => expect(download).toHaveBeenCalledWith(2027, "pdf"));
    } finally {
      vi.useRealTimers();
    }
  });

  it("announces an empty report after downloading it", async () => {
    download.mockResolvedValue({
      hasRecords: false,
      hasAvailableSections: true,
      hasUnavailableSections: false,
    });
    render(<PersonalYearExport />);

    fireEvent.click(screen.getByRole("button", { name: "Download ZIP" }));

    expect(await screen.findByRole("status")).toHaveTextContent(/No records were found for/);
  });

  it("explains when no report sections are available to the account", async () => {
    download.mockResolvedValue({
      hasRecords: false,
      hasAvailableSections: false,
      hasUnavailableSections: true,
    });
    render(<PersonalYearExport />);

    fireEvent.click(screen.getByRole("button", { name: "Download ZIP" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      /No sections are available for your account.*empty report was downloaded/i
    );
  });

  it("mentions restricted sections when an empty report is only partially available", async () => {
    download.mockResolvedValue({
      hasRecords: false,
      hasAvailableSections: true,
      hasUnavailableSections: true,
    });
    render(<PersonalYearExport />);

    fireEvent.click(screen.getByRole("button", { name: "Download ZIP" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      /Some sections are unavailable for your account/
    );
  });

  it("keeps the year control and download available after a request error", async () => {
    download.mockRejectedValue(new Error("network"));
    render(<PersonalYearExport />);

    fireEvent.click(screen.getByRole("button", { name: "Download ZIP" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "We couldn't prepare your download. Check your connection and try again."
    );
    expect(alert).toHaveAttribute("aria-live", "assertive");
    expect(screen.getByLabelText("Reporting year")).toBeEnabled();
    expect(screen.getByRole("button", { name: "Download ZIP" })).toBeEnabled();
  });

  it("explains when the export rate limit is reached", async () => {
    download.mockRejectedValue({ response: { status: 429 } });
    render(<PersonalYearExport />);

    fireEvent.click(screen.getByRole("button", { name: "Download ZIP" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/too many downloads/i);
  });

  it("shows the server's size or row limit explanation", async () => {
    download.mockRejectedValue({
      response: {
        status: 400,
        data: new Blob(
          [JSON.stringify({ detail: "This year contains too many records to export at once." })],
          {
            type: "application/json",
          }
        ),
      },
    });
    render(<PersonalYearExport />);

    fireEvent.click(screen.getByRole("button", { name: "Download ZIP" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/too many records to export/i);
  });

  it("shows a year validation message returned as a field error", async () => {
    download.mockRejectedValue({
      response: {
        status: 400,
        data: new Blob([JSON.stringify({ year: ["Choose a supported year."] })]),
      },
    });
    render(<PersonalYearExport />);

    fireEvent.click(screen.getByRole("button", { name: "Download ZIP" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Choose a supported year.");
  });

  it("explains when the signed-in session needs refreshing", async () => {
    download.mockRejectedValue({ response: { status: 401 } });
    render(<PersonalYearExport />);

    fireEvent.click(screen.getByRole("button", { name: "Download ZIP" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/session has expired/i);
  });
});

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
    fireEvent.click(screen.getByRole("button", { name: "Download ZIP" }));

    await waitFor(() => expect(download).toHaveBeenCalledWith(2025, "zip"));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Your annual records download is ready."
    );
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
      /No sections are available for your account/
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

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "We couldn't prepare your download. Check your connection and try again."
    );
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

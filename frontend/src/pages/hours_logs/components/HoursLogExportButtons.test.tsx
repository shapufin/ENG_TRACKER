import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { HoursLogExportButtons } from "./HoursLogExportButtons";

vi.mock("@/utils/exportUtils", () => ({
  exportData: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: { error: vi.fn() },
}));

const h = vi.hoisted(() => ({ renderPdf: vi.fn(), download: vi.fn() }));
vi.mock("@/services/exportService", () => ({ exportService: { renderPdf: h.renderPdf } }));
vi.mock("@/lib/download", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/download")>()),
  downloadBlobResponse: h.download,
}));

import { exportData } from "@/utils/exportUtils";

interface Row {
  user: string;
  hours: number;
}

const logs: Row[] = [{ user: "alice", hours: 4 }];
const pdfParams = {
  source: "overtime" as const,
  date_from: "2026-06-01",
  date_to: "2026-06-30",
  user: "7",
};

async function choose(format: string) {
  fireEvent.pointerDown(screen.getByRole("button", { name: "Export" }), {
    button: 0,
    ctrlKey: false,
  });
  fireEvent.click(await screen.findByRole("menuitem", { name: `Export ${format}` }));
}

describe("HoursLogExportButtons", () => {
  const onCsv = vi.fn().mockResolvedValue(undefined);

  beforeEach(() => {
    vi.clearAllMocks();
    h.renderPdf.mockResolvedValue({ blob: new Blob(["%PDF"]), filename: "overtime-log.pdf" });
  });

  it("calls onExportCsv for CSV and does not call exportData", async () => {
    const onExportCsv = vi.fn().mockResolvedValue(undefined);
    const onFetchAll = vi.fn().mockResolvedValue(logs);
    render(
      <HoursLogExportButtons
        logs={logs}
        filename="ot"
        pdfParams={pdfParams}
        onFetchAll={onFetchAll}
        onExportCsv={onExportCsv}
      />
    );
    await choose("CSV");
    await waitFor(() => expect(onExportCsv).toHaveBeenCalled());
    // CSV is built by the server, never in the browser.
    expect(exportData).not.toHaveBeenCalled();
  });

  it("still uses onFetchAll + exportData for JSON when onExportCsv is provided", async () => {
    const onExportCsv = vi.fn().mockResolvedValue(undefined);
    const onFetchAll = vi.fn().mockResolvedValue(logs);
    render(
      <HoursLogExportButtons
        logs={logs}
        filename="ot"
        pdfParams={pdfParams}
        onFetchAll={onFetchAll}
        onExportCsv={onExportCsv}
      />
    );
    await choose("JSON");
    await waitFor(() => expect(onFetchAll).toHaveBeenCalled());
    expect(exportData).toHaveBeenCalledWith(logs, "ot", "json");
    // onExportCsv must NOT be called for JSON.
    expect(onExportCsv).not.toHaveBeenCalled();
  });

  it("shows error toast when onExportCsv throws", async () => {
    const { toast } = await import("sonner");
    const onExportCsv = vi.fn().mockRejectedValue(new Error("Export failed"));
    render(
      <HoursLogExportButtons
        logs={logs}
        filename="ot"
        pdfParams={pdfParams}
        onExportCsv={onExportCsv}
      />
    );
    await choose("CSV");
    await waitFor(() => expect(onExportCsv).toHaveBeenCalled());
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
  });

  it("renders a single Export menu trigger across all viewports", async () => {
    const onExportCsv = vi.fn().mockResolvedValue(undefined);
    const onFetchAll = vi.fn().mockResolvedValue(logs);
    render(
      <HoursLogExportButtons
        logs={logs}
        filename="ot"
        pdfParams={pdfParams}
        onFetchAll={onFetchAll}
        onExportCsv={onExportCsv}
      />
    );

    const trigger = screen.getByRole("button", { name: "Export" });
    expect(screen.queryByText("Export CSV")).not.toBeInTheDocument();

    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByRole("menuitem", { name: /CSV/i }));
    await waitFor(() => expect(onExportCsv).toHaveBeenCalled());
    expect(exportData).not.toHaveBeenCalled();

    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByRole("menuitem", { name: /JSON/i }));
    await waitFor(() => expect(onFetchAll).toHaveBeenCalled());
    expect(exportData).toHaveBeenCalledWith(logs, "ot", "json");
  });

  it("renders the PDF report of the page's range and downloads it", async () => {
    render(
      <HoursLogExportButtons logs={logs} filename="ot" pdfParams={pdfParams} onExportCsv={onCsv} />
    );
    await choose("PDF");
    await waitFor(() => expect(h.download).toHaveBeenCalled());
    expect(h.renderPdf).toHaveBeenCalledWith("hours_log.report", pdfParams);
    expect(h.download).toHaveBeenCalledWith(expect.any(Blob), "overtime-log.pdf");
    expect(onCsv).not.toHaveBeenCalled();
    expect(exportData).not.toHaveBeenCalled();
  });

  it("says what the files cover", async () => {
    render(
      <HoursLogExportButtons
        logs={logs}
        filename="ot"
        pdfParams={pdfParams}
        onExportCsv={onCsv}
        scopeLabel="All requests"
      />
    );
    fireEvent.pointerDown(screen.getByRole("button", { name: "Export" }), {
      button: 0,
      ctrlKey: false,
    });
    expect(await screen.findByText("All requests")).toBeInTheDocument();
  });

  it("shows the service's message and downloads nothing when the PDF cannot be made", async () => {
    const { toast } = await import("sonner");
    h.renderPdf.mockRejectedValue(
      new Error("Narrow the date range: a PDF holds at most 5000 rows.")
    );
    render(
      <HoursLogExportButtons logs={logs} filename="ot" pdfParams={pdfParams} onExportCsv={onCsv} />
    );
    await choose("PDF");
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("PDF export failed", {
        description: "Narrow the date range: a PDF holds at most 5000 rows.",
      })
    );
    expect(h.download).not.toHaveBeenCalled();
  });
});

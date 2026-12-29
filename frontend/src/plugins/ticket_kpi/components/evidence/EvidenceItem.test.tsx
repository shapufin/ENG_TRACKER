import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { beforeEach, expect, it, vi } from "vitest";
import { downloadBlobResponse } from "@/lib/download";
import { ticketKPIService } from "../../services/ticketKPIService";
import type { KPIEvidence } from "../../types/ticketKPI";
import { EvidenceItem } from "./EvidenceItem";

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
vi.mock("@/lib/download", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/download")>()),
  downloadBlobResponse: vi.fn(),
}));
vi.mock("../../services/ticketKPIService", () => ({
  ticketKPIService: { downloadEvidenceFile: vi.fn() },
}));

const item = {
  id: 4,
  user: 1,
  month: "2026-12-01",
  clients: [],
  evidence_type: "document",
  description: "Proof",
  file: "/media/report.docx",
  file_name: "report.docx",
  status: "pending",
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
} as unknown as KPIEvidence;

const noop = () => {};
const show = (overrides: Partial<KPIEvidence> = {}) =>
  render(
    <EvidenceItem
      item={{ ...item, ...overrides }}
      canReview={false}
      onReview={noop}
      onUnreview={noop}
      onDelete={noop}
      onViewEmail={noop}
    />
  );

beforeEach(() => vi.clearAllMocks());

it("saves an office document under its own name", async () => {
  const blob = new Blob(["x"]);
  vi.mocked(ticketKPIService.downloadEvidenceFile).mockResolvedValue(blob);
  show();
  fireEvent.click(screen.getByRole("button", { name: "Open file" }));
  await waitFor(() => expect(downloadBlobResponse).toHaveBeenCalledWith(blob, "report.docx"));
});

it("says so when the file cannot be opened", async () => {
  vi.mocked(ticketKPIService.downloadEvidenceFile).mockRejectedValue({ response: { status: 404 } });
  show();
  fireEvent.click(screen.getByRole("button", { name: "Open file" }));
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Could not open the file."));
});

it("saves a web page under its own name: the server never lets it open in the app", async () => {
  const blob = new Blob(["<p>"], { type: "application/octet-stream" });
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  vi.mocked(ticketKPIService.downloadEvidenceFile).mockResolvedValue(blob);
  show({ file: "/media/page.html", file_name: "page.html" });
  fireEvent.click(screen.getByRole("button", { name: "Open file" }));
  await waitFor(() => expect(downloadBlobResponse).toHaveBeenCalledWith(blob, "page.html"));
  expect(open).not.toHaveBeenCalled();
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { AxiosError, type InternalAxiosRequestConfig } from "axios";
import api from "@/lib/api";
import { exportService } from "./exportService";

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  default: { post: vi.fn() },
}));

beforeEach(() => vi.resetAllMocks());

describe("exportService", () => {
  it("posts a PDF render with the download timeout and parses the UTF-8 filename", async () => {
    const blob = new Blob(["PDF"]);
    const signal = new AbortController().signal;
    vi.mocked(api.post).mockResolvedValue({
      data: blob,
      headers: { "content-disposition": "attachment; filename*=UTF-8''%C3%87ek.pdf" },
    });

    await expect(exportService.renderPdf("hr.report", { year: 2026 }, { signal })).resolves.toEqual(
      {
        blob,
        filename: "Çek.pdf",
      }
    );
    expect(api.post).toHaveBeenCalledWith(
      "/exports/pdf/",
      {
        kind: "hr.report",
        params: { year: 2026 },
      },
      { timeout: 60_000, responseType: "blob", signal }
    );
  });

  it("posts PNG renders and accepts a quoted filename", async () => {
    const blob = new Blob(["PNG"]);
    vi.mocked(api.post).mockResolvedValue({
      data: blob,
      headers: { "content-disposition": 'attachment; filename="Team chart.png"' },
    });
    await expect(exportService.renderPng("organigrama.chart", {})).resolves.toEqual({
      blob,
      filename: "Team chart.png",
    });
    expect(api.post).toHaveBeenCalledWith(
      "/exports/png/",
      { kind: "organigrama.chart", params: {} },
      { timeout: 60_000, responseType: "blob" }
    );
  });

  it.each([502, 503, 504])("maps renderer status %i to the export error copy", async (status) => {
    vi.mocked(api.post).mockRejectedValue({ response: { status } });
    await expect(exportService.renderPdf("hr.report", {})).rejects.toThrow(
      "PDF service is busy or unavailable, try again in a minute"
    );
  });

  it("propagates other errors", async () => {
    const error = new Error("Permission denied");
    vi.mocked(api.post).mockRejectedValue(error);
    await expect(exportService.renderPdf("hr.report", {})).rejects.toBe(error);
  });

  it.each([400, 403])("passes on the server detail of a %i", async (status) => {
    const config = {} as InternalAxiosRequestConfig;
    const data = { detail: "This report is outside your scope." };
    const response = { status, data, statusText: "", headers: {}, config };
    const error = new AxiosError("Request failed", "ERR_BAD_REQUEST", config, null, response);
    vi.mocked(api.post).mockRejectedValue(error);
    await expect(exportService.renderPdf("hr.report", {})).rejects.toMatchObject({
      message: "This report is outside your scope.",
      cause: error,
    });
  });
});

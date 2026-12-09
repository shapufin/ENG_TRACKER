import { beforeEach, describe, expect, it, vi } from "vitest";
import api from "@/lib/api";
import { downloadBlobResponse } from "@/lib/download";
import { downloadYearPack, yearPackErrorMessage } from "./yearPackService";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));
vi.mock("@/lib/download", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/download")>()),
  downloadBlobResponse: vi.fn(),
}));

describe("downloadYearPack", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.get).mockResolvedValue({
      data: new Blob(["zip"]),
      headers: {
        "content-disposition": 'attachment; filename="year-pack-jane-doe-2025.zip"',
        "x-export-has-records": "true",
        "x-export-has-available-sections": "true",
        "x-export-has-unavailable-sections": "false",
      },
    });
  });

  it("saves the member's pack under the server's file name and outlasts the default timeout", async () => {
    const result = await downloadYearPack(2025, "zip", 42);

    expect(api.get).toHaveBeenCalledWith("/plugins/ticket_kpi/reports/year-pack/", {
      params: { year: 2025, file: "zip", user_id: 42 },
      responseType: "blob",
      timeout: 300_000,
    });
    expect(downloadBlobResponse).toHaveBeenCalledWith(
      expect.any(Blob),
      "year-pack-jane-doe-2025.zip"
    );
    expect(result).toEqual({
      hasRecords: true,
      hasAvailableSections: true,
      hasUnavailableSections: false,
    });
  });

  it("asks for the caller's own pack without a user id", async () => {
    await downloadYearPack(2025, "pdf");

    expect(vi.mocked(api.get).mock.calls[0][1]?.params).toEqual({ year: 2025, file: "pdf" });
  });

  it("gives a standalone PDF one render's timeout, not the archive's", async () => {
    await downloadYearPack(2025, "pdf");

    expect(vi.mocked(api.get).mock.calls[0][1]?.timeout).toBe(60_000);
  });
});

describe("yearPackErrorMessage", () => {
  it.each([502, 503, 504])("tells the user to retry when the PDF service answers %i", async (status) => {
    await expect(yearPackErrorMessage({ response: { status } })).resolves.toBe(
      "PDF service is busy or unavailable, try again in a minute"
    );
  });

  it("keeps the generic message for other failures", async () => {
    await expect(yearPackErrorMessage({ response: { status: 500 } })).resolves.toMatch(
      /couldn't prepare your download/
    );
  });
});

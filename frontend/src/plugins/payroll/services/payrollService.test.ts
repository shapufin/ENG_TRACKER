import { describe, it, expect, vi, beforeEach } from "vitest";
import api from "@/lib/api";
import { downloadBlobResponse } from "@/lib/download";
import { payrollService } from "./payrollService";

vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn(), put: vi.fn() },
  getErrorStatus: (error: any) => error?.response?.status ?? null,
}));

vi.mock("@/lib/download", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/download")>()),
  downloadBlobResponse: vi.fn(),
}));
vi.mock("@/lib/api-utils", () => ({
  normalizeList: (d: any) => (Array.isArray(d) ? d : (d?.results ?? [])),
}));

const BASE = "/plugins/payroll";

beforeEach(() => vi.clearAllMocks());

describe("payrollService URL contracts", () => {
  it("getConfiguration calls /plugins/payroll/configuration/", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: {} } as any);
    await payrollService.getConfiguration();
    expect(api.get).toHaveBeenCalledWith(`${BASE}/configuration/`);
  });

  it("updateConfiguration PATCHes /plugins/payroll/configuration/1/", async () => {
    vi.mocked(api.patch).mockResolvedValue({ data: {} } as any);
    await payrollService.updateConfiguration({});
    expect(api.patch).toHaveBeenCalledWith(`${BASE}/configuration/1/`, {});
  });

  it("getWages calls /plugins/payroll/wages/", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: [] } as any);
    await payrollService.getWages();
    expect(api.get).toHaveBeenCalledWith(`${BASE}/wages/`, { params: undefined });
  });

  it("createWage POSTs to /plugins/payroll/wages/", async () => {
    vi.mocked(api.post).mockResolvedValue({ data: {} } as any);
    await payrollService.createWage({});
    expect(api.post).toHaveBeenCalledWith(`${BASE}/wages/`, {});
  });

  it("getRuleSets calls /plugins/payroll/rule-sets/", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: [] } as any);
    await payrollService.getRuleSets();
    expect(api.get).toHaveBeenCalledWith(`${BASE}/rule-sets/`, { params: undefined });
  });

  it("getRunYears reads business_year and years from runs/scope/", async () => {
    vi.mocked(api.get).mockResolvedValue({
      data: { business_year: 2026, years: [2026, 2025], run_scope: "company" },
    } as any);
    const years = await payrollService.getRunYears();
    expect(api.get).toHaveBeenCalledWith(`${BASE}/runs/scope/`);
    expect(years).toEqual({ businessYear: 2026, years: [2026, 2025] });
  });

  it("getRuns calls /plugins/payroll/runs/", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: [] } as any);
    await payrollService.getRuns();
    expect(api.get).toHaveBeenCalledWith(`${BASE}/runs/`, { params: undefined });
  });

  it("createRun POSTs to /plugins/payroll/runs/", async () => {
    vi.mocked(api.post).mockResolvedValue({ data: {} } as any);
    await payrollService.createRun({} as any);
    expect(api.post).toHaveBeenCalledWith(`${BASE}/runs/`, {});
  });

  it("finalizeRun POSTs to /plugins/payroll/runs/:id/finalize/", async () => {
    vi.mocked(api.post).mockResolvedValue({ data: {} } as any);
    await payrollService.finalizeRun(1);
    expect(api.post).toHaveBeenCalledWith(`${BASE}/runs/1/finalize/`);
  });

  it("getWorkCalendars calls /plugins/payroll/work-calendar/", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: [] } as any);
    await payrollService.getWorkCalendars();
    expect(api.get).toHaveBeenCalledWith(`${BASE}/work-calendar/`, { params: undefined });
  });

  it("never uses /api/ prefix", () => {
    expect(BASE).not.toContain("/api/");
    expect(BASE).toBe("/plugins/payroll");
  });
});

describe("run files", () => {
  it("keep the server's month in their name", async () => {
    const answer = (name: string) =>
      ({ data: "x", headers: { "content-disposition": `attachment; filename="${name}"` } }) as any;
    vi.mocked(api.get).mockResolvedValueOnce(answer("payroll_2026-11.xlsx"));
    await payrollService.exportRunExcel(7);
    vi.mocked(api.get).mockResolvedValueOnce(answer("payroll_2026-11.pdf"));
    await payrollService.exportRunPdf(7);
    expect(vi.mocked(downloadBlobResponse).mock.calls.map(([, name]) => name)).toEqual([
      "payroll_2026-11.xlsx",
      "payroll_2026-11.pdf",
    ]);
  });
});

describe("PDF export error mapping", () => {
  const unavailable = "PDF service is busy or unavailable, try again in a minute";

  it.each([502, 503, 504])("exportRunPdf maps a %i to the retry message", async (status) => {
    vi.mocked(api.get).mockRejectedValue({ response: { status } });
    await expect(payrollService.exportRunPdf(7)).rejects.toThrow(unavailable);
  });

  it.each([502, 503, 504])("downloadPayslip maps a %i to the retry message", async (status) => {
    vi.mocked(api.get).mockRejectedValue({ response: { status } });
    await expect(payrollService.downloadPayslip(7, 3)).rejects.toThrow(unavailable);
  });

  it("exportRunPdf rethrows other failures unchanged", async () => {
    const failure = { response: { status: 403 } };
    vi.mocked(api.get).mockRejectedValue(failure);
    await expect(payrollService.exportRunPdf(7)).rejects.toBe(failure);
  });
});

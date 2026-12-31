import { beforeEach, describe, expect, it, vi } from "vitest";
import api from "@/lib/api";
import { listAllPages } from "@/lib/list-all-pages";
import { onboardingService } from "@/plugins/onboarding/services/onboardingService";
import { payrollService } from "@/plugins/payroll/services/payrollService";
import { skillCategoryService, skillService } from "@/plugins/skills/services/skillsService";
import { ticketKPIService } from "@/plugins/ticket_kpi/services/ticketKPIService";

vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn(), put: vi.fn() },
  getErrorStatus: () => null,
}));

const twoPages = () => {
  vi.mocked(api.get)
    .mockResolvedValueOnce({ data: { results: [{ id: 1 }], next: "?page=2" } } as never)
    .mockResolvedValueOnce({ data: { results: [{ id: 2 }], next: null } } as never);
};

beforeEach(() => vi.resetAllMocks());

describe("lists that show every row follow DRF's next link", () => {
  it.each([
    ["payroll wages", () => payrollService.getWages()],
    ["payroll rule sets", () => payrollService.getRuleSets()],
    ["payroll runs", () => payrollService.getRuns({ year: 2026 })],
    ["onboarding folders", () => onboardingService.getFolders(1, null)],
    ["onboarding documents", () => onboardingService.getDocuments(1, null)],
    ["own ticket batches", () => ticketKPIService.getMyBatches()],
    ["overtime ticket links", () => ticketKPIService.getLinks({ review_status: "pending" })],
    ["standby ticket links", () => ticketKPIService.listStandbyLinks()],
    ["skill categories", () => skillCategoryService.list()],
    ["skills", () => skillService.list()],
  ])("%s", async (_name, load) => {
    twoPages();
    expect(await load()).toEqual([{ id: 1 }, { id: 2 }]);
  });

  it("keeps the caller's filters on later pages", async () => {
    twoPages();
    await listAllPages("/x/", { year: 2026 });
    expect(api.get).toHaveBeenLastCalledWith("/x/", { params: { year: 2026, page: 2 } });
  });

  it("fails loudly instead of returning a cut list", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { results: [], next: "?page=2" } } as never);
    await expect(listAllPages("/x/")).rejects.toThrow(/too many pages/i);
  });
});

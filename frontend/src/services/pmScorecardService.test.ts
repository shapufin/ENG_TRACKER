import { beforeEach, describe, expect, it, vi } from "vitest";
import api from "@/lib/api";
import { buildScorecardOverviewCsv, pmScorecardService } from "./pmScorecardService";

vi.mock("@/lib/api", () => ({
  default: { get: vi.fn() },
}));

beforeEach(() => vi.clearAllMocks());

describe("pmScorecardService.exportRecords", () => {
  it("downloads the workbook with the current filters and the server filename", async () => {
    const blob = new Blob(["xlsx"]);
    vi.mocked(api.get).mockResolvedValue({
      data: blob,
      headers: { "content-disposition": 'attachment; filename="records-2026-12-21.xlsx"' },
    } as never);

    const result = await pmScorecardService.exportRecords({
      type: "pip",
      status: "awaiting_approval",
    });

    expect(api.get).toHaveBeenCalledWith("/plugins/tl_scorecard/pm/records/export/", {
      params: { type: "pip", status: "awaiting_approval" },
      responseType: "blob",
    });
    expect(result).toEqual({ blob, filename: "records-2026-12-21.xlsx" });
  });
});

describe("buildScorecardOverviewCsv", () => {
  it("exports Unavailable, never 0 or blank, when a source is missing", () => {
    const csv = buildScorecardOverviewCsv([
      {
        id: 1,
        name: "=Example",
        team_name: null,
        team_size: 1,
        record_count: 0,
        open_idle_count: 0,
        unaddressed_absence_count: 0,
        active_pip_count: 0,
        awaiting_pip_count: 0,
      },
    ]);
    const [header, row] = csv.split("\r\n");
    expect(header.split(",").slice(-14)).toEqual([
      "Clients",
      "On time %",
      "Leave on time %",
      "Overtime on time %",
      "Standby on time %",
      "Waiting",
      "Oldest waiting (days)",
      "Breaches (30d)",
      "Tickets closed (30d)",
      "Ticket SLA breaches (30d)",
      "Closed tickets without SLA info",
      "People with ticket upload",
      "SLA status",
      "Queue",
    ]);
    expect(row).toContain("'=Example");
    expect(row.split(",").slice(-14)).toEqual(Array(14).fill("Unavailable"));
  });
});

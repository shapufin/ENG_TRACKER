import { describe, expect, it } from "vitest";
import { buildAvailabilityGroups, mostOutOnOneDay } from "./pmAvailability";
import type { PmLineManagerSummary, PmWorkspaceLeaveRow } from "@/services/pmWorkspaceService";

const row = (id: number, user_id: number, start_date: string, end_date: string) =>
  ({
    id,
    user_id,
    user_name: `User ${user_id}`,
    is_line_manager: false,
    line_manager_ids: [10],
    clients: ["Acme"],
    team_name: null,
    status: "approved",
    start_date,
    end_date,
  }) as PmWorkspaceLeaveRow;

// 2026-12-05 is a Saturday; 2026-12-07 a Monday.
describe("mostOutOnOneDay", () => {
  it("skips weekends when a working day is shown", () => {
    const rows = [row(1, 1, "2026-12-05", "2026-12-07"), row(2, 2, "2026-12-05", "2026-12-06")];
    expect(mostOutOnOneDay(rows, "2026-12-05", "2026-12-07")).toEqual({
      count: 1,
      day: "2026-12-07",
    });
  });

  it("falls back to the weekend when nothing else is shown", () => {
    const rows = [row(1, 1, "2026-12-05", "2026-12-05")];
    expect(mostOutOnOneDay(rows, "2026-12-05", "2026-12-06")?.day).toBe("2026-12-05");
  });

  it("skips public holidays", () => {
    const rows = [row(1, 1, "2026-12-07", "2026-12-09"), row(2, 2, "2026-12-08", "2026-12-08")];
    expect(mostOutOnOneDay(rows, "2026-12-07", "2026-12-09", new Set(["2026-12-08"]))).toEqual({
      count: 1,
      day: "2026-12-07",
    });
  });

  it("keeps the first day on a tie", () => {
    const rows = [row(1, 1, "2026-12-07", "2026-12-08")];
    expect(mostOutOnOneDay(rows, "2026-12-07", "2026-12-08")?.day).toBe("2026-12-07");
  });

  it("counts people, not requests, including one person with two requests", () => {
    const rows = [
      row(1, 1, "2026-12-07", "2026-12-07"),
      row(2, 1, "2026-12-07", "2026-12-07"),
      row(3, 2, "2026-12-07", "2026-12-07"),
    ];
    expect(mostOutOnOneDay(rows, "2026-12-07", "2026-12-07")?.count).toBe(2);
  });

  it("is empty when nobody is out", () => {
    expect(mostOutOnOneDay([], "2026-12-07", "2026-12-08")).toBeNull();
  });
});

const lm = (id: number) =>
  ({ id, name: `LM ${id}`, team_name: null, clients: ["Acme"] }) as unknown as PmLineManagerSummary;

describe("buildAvailabilityGroups with a missing roster", () => {
  it("lists nobody as not on leave", () => {
    const base = {
      rows: [row(1, 1, "2026-12-07", "2026-12-07")],
      lineManagers: [lm(10), lm(20)],
      rosters: new Map([[10, []]]),
      status: "all" as const,
      search: "",
      from: "2026-12-07",
      to: "2026-12-08",
    };
    const client = buildAvailabilityGroups({ ...base, grouping: "client" });
    expect(client[0].absent).toEqual([]);
    const byManager = buildAvailabilityGroups({ ...base, grouping: "line_manager" });
    expect(byManager[1].absent).toEqual([]);
    expect(byManager[0].absent.map((p) => p.id)).toEqual([10]);
  });
});

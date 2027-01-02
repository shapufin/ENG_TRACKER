import { describe, expect, it } from "vitest";
import { countPeople, rangeProblem, selectLeave, type LeaveFilters } from "./pmAvailability";
import type { PmWorkspaceLeaveRow } from "@/services/pmWorkspaceService";

const row = (id: number, over: Partial<PmWorkspaceLeaveRow> = {}) =>
  ({
    id,
    user_id: id,
    user_name: `User ${id}`,
    is_line_manager: false,
    line_manager_ids: [10],
    clients: ["Acme"],
    team_name: "Alpha",
    status: "approved",
    start_date: "2026-12-07",
    end_date: "2026-12-08",
    ...over,
  }) as PmWorkspaceLeaveRow;

const ALL: LeaveFilters = { status: "all", search: "" };
const ids = (rows: PmWorkspaceLeaveRow[], filters: Partial<LeaveFilters> = {}) =>
  selectLeave(rows, { ...ALL, ...filters }).map((item) => item.id);

describe("selectLeave", () => {
  it("counts duplicate request ids once", () => {
    expect(ids([row(1), row(1), row(2)])).toEqual([1, 2]);
  });

  it("orders by start date, then request, and keeps each request once", () => {
    const rows = [
      row(4, { start_date: "2026-12-09" }),
      row(3, { line_manager_ids: [10, 11], clients: ["Acme", "Beta"] }),
      row(2),
    ];
    expect(ids(rows)).toEqual([2, 3, 4]);
    expect(rows.map((item) => item.id)).toEqual([4, 3, 2]);
  });

  it("splits approved from pending", () => {
    const rows = [row(1), row(2, { status: "pending" })];
    expect(ids(rows, { status: "approved" })).toEqual([1]);
    expect(ids(rows, { status: "pending" })).toEqual([2]);
  });

  it("searches team and combines every filter", () => {
    const rows = [
      row(1, { user_name: "Arti Hoxha" }),
      row(2, { line_manager_ids: [11] }),
      row(3, { team_name: "Gamma", status: "pending" }),
    ];
    expect(ids(rows, { search: " arti " })).toEqual([]);
    expect(ids(rows, { search: "duka" })).toEqual([]);
    expect(ids(rows, { search: "gamma", status: "pending" })).toEqual([3]);
    expect(ids(rows, { search: "gamma", status: "approved" })).toEqual([]);
    expect(ids(rows, { search: "acme" })).toEqual([]);
  });

  it("does not find a leave type, a half day or a reason", () => {
    const rows = [
      row(1, { request_type: "sick", is_half_day: true, half_day_period: "am", reason: "flu" }),
    ];
    for (const search of ["sick", "half", "flu"]) expect(ids(rows, { search })).toEqual([]);
  });
});

describe("countPeople", () => {
  it("counts a person with two requests once", () => {
    expect(countPeople([row(1, { user_id: 7 }), row(2, { user_id: 7 }), row(3)])).toBe(2);
  });
});

describe("rangeProblem", () => {
  it("allows one day and 400 days, both ends included", () => {
    expect(rangeProblem("2026-12-15", "2026-12-15")).toBeNull();
    expect(rangeProblem("2026-01-01", "2027-02-04")).toBeNull();
  });
  it("refuses 401 days and an end before the start", () => {
    expect(rangeProblem("2026-01-01", "2027-02-05")).toBe("Choose 400 days or fewer.");
    expect(rangeProblem("2026-12-15", "2026-12-14")).toBe(
      "Choose an end date on or after the start date."
    );
  });
});

describe("team-only availability", () => {
  it("searches team names only, including the no-team label", () => {
    const rows = [row(1, { user_name: "Arti Hoxha" }), row(2, { team_name: null })];
    expect(ids(rows, { search: "arti" })).toEqual([]);
    expect(ids(rows, { search: "bledi" })).toEqual([]);
    expect(ids(rows, { search: "no team" })).toEqual([2]);
  });
});

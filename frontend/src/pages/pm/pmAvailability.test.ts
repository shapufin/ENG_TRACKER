import { describe, expect, it } from "vitest";
import {
  countPeople,
  groupByTeam,
  rangeProblem,
  selectLeave,
  type LeaveFilters,
} from "./pmAvailability";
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

const NAMES = new Map([
  [10, "Bledi Kola"],
  [11, "Arben Duka"],
]);
const ALL: LeaveFilters = { managerId: null, status: "all", search: "" };
const ids = (rows: PmWorkspaceLeaveRow[], filters: Partial<LeaveFilters> = {}) =>
  selectLeave(rows, { ...ALL, ...filters }, NAMES).map((item) => item.id);

describe("selectLeave", () => {
  it("orders by start date, then request, and keeps each request once", () => {
    const rows = [
      row(4, { start_date: "2026-12-09" }),
      row(3, { line_manager_ids: [10, 11], clients: ["Acme", "Beta"] }),
      row(2),
    ];
    expect(ids(rows)).toEqual([2, 3, 4]);
    expect(rows.map((item) => item.id)).toEqual([4, 3, 2]);
  });

  it("matches a Line Manager by id, never by name", () => {
    const rows = [row(1, { user_name: "Arben Duka" }), row(2, { line_manager_ids: [10, 11] })];
    expect(ids(rows, { managerId: 11 })).toEqual([2]);
  });

  it("splits approved from pending", () => {
    const rows = [row(1), row(2, { status: "pending" })];
    expect(ids(rows, { status: "approved" })).toEqual([1]);
    expect(ids(rows, { status: "pending" })).toEqual([2]);
  });

  it("searches person, Line Manager and team, never a client, and combines every filter", () => {
    const rows = [
      row(1, { user_name: "Arti Hoxha" }),
      row(2, { line_manager_ids: [11] }),
      row(3, { team_name: "Gamma", status: "pending" }),
    ];
    expect(ids(rows, { search: " arti " })).toEqual([1]);
    expect(ids(rows, { search: "duka" })).toEqual([2]);
    expect(ids(rows, { search: "gamma", managerId: 10, status: "pending" })).toEqual([3]);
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

describe("groupByTeam", () => {
  it("orders teams and people, the Line Manager first, and keeps a person's requests together", () => {
    const groups = groupByTeam(
      [
        row(1, { team_name: null }),
        row(2, { user_id: 7 }),
        row(3, { user_id: 10, is_line_manager: true }),
        row(4, { user_id: 7 }),
      ],
      NAMES
    );
    expect(groups.map((group) => group.team)).toEqual(["Alpha", "No team"]);
    expect(groups[0].people.map((rows) => rows.map((item) => item.id))).toEqual([[3], [2, 4]]);
    expect(groups[0].managers).toEqual(["Bledi Kola"]);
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

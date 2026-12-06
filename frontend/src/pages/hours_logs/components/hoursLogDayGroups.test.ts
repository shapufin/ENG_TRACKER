import { describe, it, expect } from "vitest";
import { buildHoursLogDayGroups, packHoursLogGroups } from "./hoursLogDayGroups";

interface Item {
  id: number;
  date: string;
  user: number;
  hours: number;
  status: string;
}

const opts = {
  getId: (r: Item) => r.id,
  getDate: (r: Item) => r.date,
  getUserId: (r: Item) => r.user,
  getHours: (r: Item) => r.hours,
  getStatus: (r: Item) => r.status,
};

describe("hoursLogDayGroups", () => {
  it("groups by user + date, keeps singletons flat, and preserves input order", () => {
    const rows: Item[] = [
      { id: 41, date: "2026-11-15", user: 1, hours: 2, status: "pending" },
      { id: 42, date: "2026-11-15", user: 1, hours: 3, status: "approved" },
      { id: 43, date: "2026-11-15", user: 2, hours: 1, status: "approved" },
      { id: 44, date: "2026-11-14", user: 1, hours: 1.5, status: "approved" },
    ];

    const groups = buildHoursLogDayGroups(rows, opts);
    expect(groups).toHaveLength(3);

    expect(groups[0].key).toBe("group:1:2026-11-15");
    expect(groups[0].isMulti).toBe(true);
    expect(groups[0].totalHours).toBe(5);
    expect(groups[0].mixedStatus).toBe("mixed");
    expect(groups[0].leafIds).toEqual([41, 42]);

    // Different user on the same date is a separate singleton group
    expect(groups[1].key).toBe("group:2:2026-11-15");
    expect(groups[1].isMulti).toBe(false);
    expect(groups[1].mixedStatus).toBe("approved");

    expect(groups[2].key).toBe("group:1:2026-11-14");
    expect(groups[2].isMulti).toBe(false);
  });

  it("packs complete groups into pages without splitting a multi-row group", () => {
    const rows: Item[] = [
      { id: 1, date: "2026-11-10", user: 1, hours: 1, status: "approved" },
      { id: 2, date: "2026-11-09", user: 1, hours: 1, status: "approved" },
      { id: 3, date: "2026-11-09", user: 1, hours: 2, status: "pending" },
      { id: 4, date: "2026-11-08", user: 1, hours: 1, status: "approved" },
    ];
    const groups = buildHoursLogDayGroups(rows, opts);
    const pages = packHoursLogGroups(groups, 2);

    // Group 0 (1 item) fits on page 1; Group 1 (2 items) would exceed 2 so starts page 2; Group 2 (1 item) starts page 3
    expect(pages).toHaveLength(3);
    expect(pages[0].map((g) => g.leafIds)).toEqual([[1]]);
    expect(pages[1].map((g) => g.leafIds)).toEqual([[2, 3]]);
    expect(pages[2].map((g) => g.leafIds)).toEqual([[4]]);
  });
});

import { describe, it, expect } from "vitest";
import { csvCell } from "./csvSafe";
import { buildLeaveRequestsCsv } from "./export-leave-requests";
import type { LeaveRequest } from "@/types";

describe("csvCell", () => {
  it.each([
    ['=HYPERLINK("x")', `"'=HYPERLINK(""x"")"`],
    ["+1", "'+1"],
    ["-2", "'-2"],
    ["@a", "'@a"],
    ["\tx", "'\tx"],
    ["\rx", `"'\rx"`],
    ["  =1+1", "'  =1+1"],
  ])("neutralises a leading formula character: %j", (input, expected) => {
    expect(csvCell(input)).toBe(expected);
  });

  it("quotes cells containing commas, quotes or newlines", () => {
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("two\nlines")).toBe('"two\nlines"');
  });

  it("passes plain text and numbers through unchanged", () => {
    expect(csvCell("plain")).toBe("plain");
    expect(csvCell(3.5)).toBe("3.5");
    expect(csvCell(-3)).toBe("-3");
  });

  it("renders null and undefined as empty", () => {
    expect(csvCell(null)).toBe("");
    expect(csvCell(undefined)).toBe("");
  });
});

describe("buildLeaveRequestsCsv", () => {
  const base = {
    user_name: "Ana",
    request_type: "vacation",
    start_date: "2026-10-12",
    end_date: "2026-10-13",
    days_requested: 2,
    status: "approved",
  } as unknown as LeaveRequest;

  it("neutralises a formula in the reason", () => {
    const csv = buildLeaveRequestsCsv([{ ...base, reason: "=cmd|' /C calc'!A0" } as LeaveRequest]);
    expect(csv.split("\n")[1]).toContain(`'=cmd|' /C calc'!A0`);
    expect(csv.split("\n")[1]).not.toMatch(/,=cmd/);
  });

  it("keeps a reason with a comma inside one cell (7 columns)", () => {
    const csv = buildLeaveRequestsCsv([{ ...base, reason: "family, trip" } as LeaveRequest]);
    expect(csv.split("\n")[1]).toBe('Ana,Vacation,2026-10-12,2026-10-13,2,approved,"family, trip"');
  });

  it("exports recovery holidays with the display label", () => {
    const csv = buildLeaveRequestsCsv([
      { ...base, request_type: "recovery_holiday" } as LeaveRequest,
    ]);
    expect(csv.split("\n")[1]).toBe("Ana,Recovery Holiday,2026-10-12,2026-10-13,2,approved,");
  });

  it("labels and includes clipped request days for every exported status", () => {
    const csv = buildLeaveRequestsCsv([
      { ...base, days_in_window: 1 },
      { ...base, status: "rejected", days_in_window: 1 },
      { ...base, status: "cancelled", days_in_window: 0 },
    ]);

    expect(csv.split("\n")).toEqual([
      "User,Type,Start Date,End Date,Days,Request days in range,Status,Reason",
      "Ana,Vacation,2026-10-12,2026-10-13,2,1,approved,",
      "Ana,Vacation,2026-10-12,2026-10-13,2,1,rejected,",
      "Ana,Vacation,2026-10-12,2026-10-13,2,0,cancelled,",
    ]);
  });

  it("keeps a multi-line reason in one record", () => {
    const csv = buildLeaveRequestsCsv([{ ...base, reason: "a\nb" } as LeaveRequest]);
    expect(csv.endsWith('"a\nb"')).toBe(true);
  });
});

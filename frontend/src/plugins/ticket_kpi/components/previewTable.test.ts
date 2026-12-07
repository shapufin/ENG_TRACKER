import { describe, expect, it } from "vitest";
import {
  formatBusinessDuration,
  formatHours,
  formatPct,
  previewCell,
  previewCellForColumn,
  previewColumns,
} from "./previewTable";

describe("ticket preview table helpers", () => {
  it("drops the raw_data object column", () => {
    expect(previewColumns({ raw_data: {}, ticket_id: "INC1", title: "x" })).toEqual([
      "ticket_id",
      "title",
    ]);
  });

  it("renders missing values as a dash instead of 'null'", () => {
    expect(previewCell(null)).toBe("—");
    expect(previewCell(undefined)).toBe("—");
    expect(previewCell("")).toBe("—");
    expect(previewCell(false)).toBe("false");
    expect(previewCell(3.5)).toBe("3.5");
  });
});

// The API sends null (not undefined) when a metric was not computed; the report
// used to print "nullh" / "null%".
describe("ticket report metric formatters", () => {
  it("shows N/A for metrics that were not computed", () => {
    expect(formatHours(null)).toBe("N/A");
    expect(formatPct(null)).toBe("N/A");
  });

  it("formats computed metrics, including zero", () => {
    expect(formatHours(4.5)).toBe("4.5h");
    expect(formatPct(0)).toBe("0%");
  });
});

describe("formatBusinessDuration", () => {
  it("converts seconds to hours and minutes", () => {
    expect(formatBusinessDuration(0)).toBe("0h 0m");
    expect(formatBusinessDuration("0")).toBe("0h 0m");
    expect(formatBusinessDuration(557)).toBe("0h 9m");
    expect(formatBusinessDuration("557.0")).toBe("0h 9m");
    expect(formatBusinessDuration(3755)).toBe("1h 3m");
    expect(formatBusinessDuration("28800")).toBe("8h 0m");
  });

  it("keeps already formatted text and handles invalid values safely", () => {
    expect(formatBusinessDuration("8h 0m")).toBe("8h 0m");
    expect(formatBusinessDuration("")).toBe("—");
    expect(formatBusinessDuration(null)).toBe("—");
    expect(formatBusinessDuration(-5)).toBe("—");
    expect(formatBusinessDuration("abc")).toBe("—");
  });

  it("formats business_duration column in previewCellForColumn", () => {
    expect(previewCellForColumn("business_duration", "557")).toBe("0h 9m");
    expect(previewCellForColumn("ticket_id", "INC0111510")).toBe("INC0111510");
  });
});

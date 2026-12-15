import { afterEach, describe, expect, it, vi } from "vitest";
import { buildCurrentMonthDateParams } from "./query-date-utils";

describe("buildCurrentMonthDateParams", () => {
  afterEach(() => vi.useRealTimers());

  it("defaults to the Tirane month, not the browser's, at a month boundary", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // 23:30 UTC on Oct 31 is already Nov 1 in Tirane (UTC+1).
    vi.setSystemTime(new Date("2026-10-31T23:30:00Z"));
    expect(buildCurrentMonthDateParams()).toEqual({
      date_from: "2026-11-01",
      date_to: "2026-11-30",
    });
  });

  it("passes a complete custom range through unchanged", () => {
    expect(buildCurrentMonthDateParams({ from: "2026-01-05", to: "2026-01-09" })).toEqual({
      date_from: "2026-01-05",
      date_to: "2026-01-09",
    });
  });
});

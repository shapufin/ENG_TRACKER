import { describe, expect, it } from "vitest";
import { calculateNextCadenceOccurrence, type HbprCadence } from "./hbprAssignment";

// The same dates as core/utils/test_cadence.py: the preview must equal what the server saves.
const next = (
  cadence: HbprCadence,
  anchorDate: string,
  cadenceDayOfWeek: number | null = 0,
  cadenceNthWeek: number | null = null,
  anchorIsHeldMeeting = true
) =>
  calculateNextCadenceOccurrence({
    cadence,
    cadenceDayOfWeek,
    cadenceNthWeek,
    anchorDate,
    anchorIsHeldMeeting,
  });

describe("calculateNextCadenceOccurrence after a held meeting", () => {
  it.each([
    ["weekly", "2026-12-07", "2026-12-14"],
    ["weekly", "2026-12-08", "2026-12-14"],
    ["weekly", "2026-12-10", "2026-12-14"],
    ["weekly", "2026-12-04", "2026-12-14"],
    ["weekly", "2026-12-11", "2026-12-21"],
    ["biweekly", "2026-12-07", "2026-12-21"],
    ["biweekly", "2026-12-08", "2026-12-21"],
    ["biweekly", "2026-12-04", "2026-12-21"],
    ["biweekly", "2026-12-11", "2026-12-28"],
  ] as const)("%s Monday plan held %s gives %s", (cadence, held, due) => {
    expect(next(cadence, held)).toBe(due);
  });

  it.each([
    ["2026-02-02", 4, -1, "2026-02-27"],
    ["2026-01-30", 4, -1, "2026-02-27"],
    ["2026-02-26", 4, -1, "2026-03-27"],
    ["2026-01-28", 4, -1, "2026-02-27"],
    ["2026-10-30", 0, 1, "2026-12-07"],
    ["2026-12-08", 0, 1, "2027-01-04"],
    // Held long after its slot: the next one stays in the following month.
    ["2026-12-04", 0, 1, "2027-01-04"],
    ["2026-12-22", 0, 1, "2027-01-04"],
    ["2026-12-31", 0, 1, "2027-01-04"],
    ["2026-11-24", 0, 1, "2026-12-07"],
    ["2026-12-07", 4, -1, "2027-01-29"],
    // Only three days across a month change count for the other month.
    ["2026-12-29", 5, 1, "2027-01-02"],
    ["2026-12-30", 5, 1, "2027-02-06"],
    ["2026-02-03", 4, -1, "2026-03-27"],
  ])("monthly held %s (weekday %s, week %s) gives %s", (held, weekday, nth, due) => {
    expect(next("monthly", held, weekday, nth)).toBe(due);
  });

  it("steps from the held date when the plan has no weekday", () => {
    expect(next("weekly", "2026-12-08", null)).toBe("2026-12-15");
    expect(next("monthly", "2026-11-20", null)).toBe("2026-12-20");
  });
});

describe("calculateNextCadenceOccurrence from a start date", () => {
  it("is the first planned day on or after it", () => {
    expect(next("weekly", "2026-12-07", 0, null, false)).toBe("2026-12-07");
    expect(next("biweekly", "2026-12-08", 0, null, false)).toBe("2026-12-14");
    expect(next("monthly", "2026-12-08", 0, 1, false)).toBe("2027-01-04");
  });
});

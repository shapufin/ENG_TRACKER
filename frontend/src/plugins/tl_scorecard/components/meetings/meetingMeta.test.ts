import { describe, expect, it } from "vitest";
import { deadlineOf, tiraneISO, valueText } from "./meetingMeta";

const DUE = "2026-12-09T13:00:00Z"; // 14:00 in Tirane

describe("deadlineOf", () => {
  const at = (now: string, first_shared_at: string | null = null) =>
    deadlineOf({ minutes_due_at: DUE, first_shared_at }, new Date(now));

  it("counts down to the deadline of the server and shows it in Tirane time", () => {
    expect(at("2026-12-08T13:00:00Z")).toMatchObject({ tone: "neutral" });
    expect(at("2026-12-08T13:00:00Z").label).toMatch(/^Minutes due Wed.* 14:00$/);
    expect(at("2026-12-09T10:00:00Z")).toMatchObject({ tone: "warning" });
    expect(at("2026-12-09T13:00:01Z")).toMatchObject({ tone: "danger" });
    expect(at("2026-12-09T13:00:01Z").label).toMatch(/^Minutes overdue/);
  });

  it("says a report released after its deadline was released late, not that it is owed", () => {
    const state = deadlineOf(
      {
        minutes_due_at: "2026-12-09T13:00:00Z",
        first_shared_at: null,
        finalised_at: "2026-12-10T08:00:00Z",
      },
      new Date("2026-12-11T08:00:00Z")
    );
    expect(state).toEqual({ tone: "warning", label: "Released late" });
  });

  it("the first share decides, however late it is now", () => {
    expect(at("2027-01-01T00:00:00Z", DUE)).toEqual({ tone: "success", label: "Shared on time" });
    expect(at("2027-01-01T00:00:00Z", "2026-12-09T13:00:01Z")).toEqual({
      tone: "warning",
      label: "Shared late",
    });
  });
});

it("sends the clock time of Tirane with its offset, summer and winter", () => {
  expect(tiraneISO("2026-12-08", "14:30")).toBe("2026-12-08T14:30:00+01:00");
  expect(tiraneISO("2026-07-08", "00:15")).toBe("2026-07-08T00:15:00+02:00");
});

it("says a value in words for the choice between two versions", () => {
  expect(valueText("")).toBe("Empty");
  expect(valueText(null)).toBe("Empty");
  expect(valueText(true)).toBe("Yes");
  expect(valueText(4)).toBe("4");
  expect(valueText("idle_risk")).toBe("IDLE risk");
  expect(valueText({ attended: false, absence_reason: "shift" })).toBe("Absent, Shift or standby");
});

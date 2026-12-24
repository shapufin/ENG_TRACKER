import { describe, it, expect } from "vitest";
import { buildCalendarEvents } from "./calendarEvents";
import type { LeaveRequest } from "@/types";

const filters = {
  showStandby: true,
  showVacation: true,
  showSick: true,
  showRecovery: true,
  showFilters: false,
  visibleUsers: new Set<number>(),
};

const leave = (extra: Partial<LeaveRequest>): LeaveRequest =>
  ({
    id: 1,
    user: 7,
    user_name: "ana",
    request_type: "vacation",
    start_date: "2026-03-09",
    end_date: "2026-03-09",
    days_requested: 1,
    reason: "",
    status: "approved",
    ...extra,
  }) as LeaveRequest;

const build = (req: LeaveRequest) => buildCalendarEvents([], [req], [], [], filters, true)[0];

describe("buildCalendarEvents half days", () => {
  it("builds a separately filterable recovery holiday event", () => {
    const request = leave({ request_type: "recovery_holiday" });
    const event = build(request);
    expect(event.type).toBe("recovery_holiday");
    expect(event.compactLabel).toMatch(/recovery/i);
    expect(
      buildCalendarEvents([], [request], [], [], { ...filters, showRecovery: false }, true)
    ).toHaveLength(0);
  });
  it("labels a morning half day with its period", () => {
    const event = build(
      leave({ days_requested: 0.5, is_half_day: true, half_day_period: "morning" })
    );

    expect(event.title).toBe("Vac: ½d (AM)");
    expect(event.compactLabel).toBe("Vacation (½ day AM)");
    expect(event.isHalfDay).toBe(true);
    expect(event.halfDayPeriod).toBe("morning");
  });

  it("labels an afternoon half day", () => {
    const event = build(
      leave({ days_requested: 0.5, is_half_day: true, half_day_period: "afternoon" })
    );

    expect(event.title).toBe("Vac: ½d (PM)");
    expect(event.halfDayPeriod).toBe("afternoon");
  });

  it("keeps the day count for a full-day request", () => {
    const event = build(leave({ days_requested: 3, end_date: "2026-03-11" }));

    expect(event.title).toBe("Vac: 3d");
    expect(event.isHalfDay).toBe(false);
  });
});

describe("buildCalendarEvents masked leave", () => {
  it("shows a leave whose type is withheld as a neutral Leave event", () => {
    const request = leave({ request_type: "leave" as LeaveRequest["request_type"] });
    const event = build(request);
    expect(event.type).toBe("leave");
    expect(event.compactLabel).toBe("Leave (1d)");
    const withoutTypes = { ...filters, showVacation: false, showSick: false, showRecovery: false };
    expect(buildCalendarEvents([], [request], [], [], withoutTypes, true)).toHaveLength(1);
    expect(
      buildCalendarEvents([], [request], [], [], { ...filters, showLeave: false }, true)
    ).toHaveLength(0);
  });
});

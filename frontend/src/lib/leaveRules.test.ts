import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closedYearLeaveError, isOwnTakenLeave } from "./leaveRules";

const me = { id: 1 };
const leave = { user: 1, status: "approved", start_date: "2026-12-16" };

describe("isOwnTakenLeave", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // 00:30 on 16 December in Tirane, still the 15th in UTC.
    vi.setSystemTime(new Date("2026-12-15T23:30:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("covers the viewer's approved leave from its first business day", () => {
    expect(isOwnTakenLeave(me, leave)).toBe(true);
    expect(isOwnTakenLeave(me, { ...leave, start_date: "2026-12-17" })).toBe(false);
  });

  it("leaves pending and rejected requests, other people and administrators alone", () => {
    expect(isOwnTakenLeave(me, { ...leave, status: "pending" })).toBe(false);
    expect(isOwnTakenLeave(me, { ...leave, status: "rejected" })).toBe(false);
    expect(isOwnTakenLeave({ id: 2 }, leave)).toBe(false);
    expect(isOwnTakenLeave({ ...me, is_staff: true }, leave)).toBe(false);
    expect(isOwnTakenLeave({ ...me, is_superuser: true }, leave)).toBe(false);
  });
});

describe("closedYearLeaveError", () => {
  it("blocks every type for others and only sick leave passes for administrators", () => {
    const staff = { id: 1, is_staff: true };
    expect(closedYearLeaveError(me, "vacation", "2025-12-30", 2026)).toMatch(/2025 is closed/);
    expect(closedYearLeaveError(me, "sick", "2025-12-30", 2026)).toMatch(/2025 is closed/);
    expect(closedYearLeaveError(staff, "vacation", "2025-12-30", 2026)).toMatch(/2025 is closed/);
    expect(closedYearLeaveError(staff, "sick", "2025-12-30", 2026)).toBeUndefined();
  });

  it("says nothing about an open year or when the rollover has never run", () => {
    expect(closedYearLeaveError(me, "vacation", "2026-01-01", 2026)).toBeUndefined();
    expect(closedYearLeaveError(me, "vacation", "2025-12-30", null)).toBeUndefined();
    expect(closedYearLeaveError(me, "vacation", "2025-12-30", undefined)).toBeUndefined();
  });
});

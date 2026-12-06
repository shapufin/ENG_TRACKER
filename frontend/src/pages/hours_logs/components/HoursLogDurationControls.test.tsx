import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { HoursLogDurationControls } from "./HoursLogDurationControls";
import { addHoursToTime, findOverlappingHoursLog } from "./hoursLogTimeUtils";

describe("HoursLogDurationControls", () => {
  it("wraps 23:30 + 2h to 01:30 and shows midnight hint", () => {
    expect(addHoursToTime("23:30", 2)).toBe("01:30");

    const onEndTimeChange = vi.fn();
    render(
      <HoursLogDurationControls
        startTime="23:30"
        endTime="01:30"
        onEndTimeChange={onEndTimeChange}
      />
    );

    expect(screen.getByText(/crosses midnight/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "+2h" }));
    expect(onEndTimeChange).toHaveBeenCalledWith("01:30");
  });

  it("disables quick duration buttons until startTime is valid", () => {
    render(<HoursLogDurationControls startTime="" endTime="" onEndTimeChange={vi.fn()} />);
    expect(screen.getByRole("button", { name: "+1h" })).toBeDisabled();
  });

  it("treats equal boundaries as non-overlapping and excludes editingId", () => {
    const logs = [
      { id: 10, date: "2026-11-15", user: 1, start_time: "18:00:00", end_time: "20:00:00" },
    ];

    // Equal boundary 20:00-22:00 does NOT overlap 18:00-20:00
    expect(
      findOverlappingHoursLog(logs, {
        date: "2026-11-15",
        startTime: "20:00",
        endTime: "22:00",
        userId: 1,
      })
    ).toBeNull();

    // Overlapping 19:00-21:00 finds id 10 unless editingId === 10
    expect(
      findOverlappingHoursLog(logs, {
        date: "2026-11-15",
        startTime: "19:00",
        endTime: "21:00",
        userId: 1,
      })?.id
    ).toBe(10);

    expect(
      findOverlappingHoursLog(logs, {
        date: "2026-11-15",
        startTime: "19:00",
        endTime: "21:00",
        editingId: 10,
        userId: 1,
      })
    ).toBeNull();
  });
});

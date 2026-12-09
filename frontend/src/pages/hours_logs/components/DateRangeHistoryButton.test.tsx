import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { DateRangeHistoryButton } from "./DateRangeHistoryButton";

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

describe("DateRangeHistoryButton", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // 2026-10-31T23:30:00Z is 2026-11-01 in Europe/Tirane (UTC+1)
    vi.setSystemTime(new Date("2026-10-31T23:30:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("displays the current Europe/Tirane business month range when customDateRange is null", () => {
    const onApply = vi.fn();
    render(<DateRangeHistoryButton customDateRange={null} onApply={onApply} />);

    const trigger = screen.getByRole("button", { name: /reporting period/i });
    expect(trigger).toHaveTextContent("01/11/2026 - 30/11/2026");
  });

  it("displays explicit customDateRange when provided", () => {
    const onApply = vi.fn();
    render(
      <DateRangeHistoryButton
        customDateRange={{ from: "2026-10-01", to: "2026-10-15" }}
        onApply={onApply}
      />
    );

    const trigger = screen.getByRole("button", { name: /reporting period/i });
    expect(trigger).toHaveTextContent("01/10/2026 - 15/10/2026");
  });

  it("calls onApply(null) when Current Month preset is applied", () => {
    const onApply = vi.fn();
    render(
      <DateRangeHistoryButton
        customDateRange={{ from: "2026-10-01", to: "2026-10-15" }}
        onApply={onApply}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /reporting period/i }));
    fireEvent.click(screen.getByRole("button", { name: "Current Month" }));

    expect(onApply).toHaveBeenCalledWith(null);
  });

  it("calls onApply with the chosen range when another preset is applied", () => {
    vi.setSystemTime(new Date("2026-11-15T12:00:00Z"));
    const onApply = vi.fn();
    render(<DateRangeHistoryButton customDateRange={null} onApply={onApply} />);

    fireEvent.click(screen.getByRole("button", { name: /reporting period/i }));
    fireEvent.click(screen.getByRole("button", { name: "Last month" }));

    expect(onApply).toHaveBeenCalledWith({ from: "2026-10-01", to: "2026-10-31" });
  });

  it("uses the prior business year for Last month at the year boundary", () => {
    vi.setSystemTime(new Date("2027-01-01T00:30:00Z"));
    const onApply = vi.fn();
    render(<DateRangeHistoryButton customDateRange={null} onApply={onApply} />);

    fireEvent.click(screen.getByRole("button", { name: /reporting period/i }));
    fireEvent.click(screen.getByRole("button", { name: "Last month" }));

    expect(onApply).toHaveBeenCalledWith({ from: "2026-12-01", to: "2026-12-31" });
  });
});

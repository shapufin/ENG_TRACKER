import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { PersonalDashboardProgressCard } from "./PersonalDashboardProgressCard";

const baseProps = {
  leaveProgress: 20,
  pendingLeaveDays: 1,
};

const renderCard = (props = {}) =>
  render(
    <MemoryRouter>
      <PersonalDashboardProgressCard {...baseProps} {...props} />
    </MemoryRouter>
  );

describe("PersonalDashboardProgressCard", () => {
  it("uses a shared GlassCard surface and tabular numeric summaries", () => {
    const { container } = renderCard();

    expect(
      screen.getByText("Your allowance and hours logged during the selected week")
    ).toBeInTheDocument();
    expect(container.querySelector(".bg-linear-to-br")).toBeNull();
    expect(container.querySelectorAll(".tabular-nums").length).toBeGreaterThanOrEqual(2);
    // Regression: inner tiles/well must sit on the card surface, not a grey
    // wash (bg-muted/30, bg-background/60) that reads as a bug on white cards.
    expect(container.innerHTML).not.toContain("bg-muted/30");
    expect(container.innerHTML).not.toContain("bg-background");
  });

  it("labels vacation usage and selected-week hours without a false completion target", () => {
    renderCard();

    expect(screen.getByLabelText("Vacation allowance used 20%")).toBeInTheDocument();
    expect(screen.getByText("Vacation allowance used")).toBeInTheDocument();
    expect(screen.getByText("Hours logged this week")).toBeInTheDocument();
    expect(screen.getByText("Overtime")).toBeInTheDocument();
    expect(screen.getByText("Standby")).toBeInTheDocument();
    expect(screen.queryByText("Target: 100%")).not.toBeInTheDocument();
    expect(screen.queryByText("On track")).not.toBeInTheDocument();
  });

  it("shows a pending-approval badge only when leave awaits review", () => {
    const { rerender } = renderCard({ pendingLeaveDays: 2 });
    expect(screen.getByText("2d pending approval")).toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <PersonalDashboardProgressCard {...baseProps} pendingLeaveDays={0} />
      </MemoryRouter>
    );
    expect(screen.queryByText("On track")).not.toBeInTheDocument();
    expect(screen.queryByText(/pending approval/)).not.toBeInTheDocument();
    expect(screen.queryByText("No pending requests")).not.toBeInTheDocument();
  });

  it("renders a This Week / Last Week selector wired to the parent handler", () => {
    const onWeekOffsetChange = vi.fn();
    renderCard({ weekOffset: 0, onWeekOffsetChange });

    const thisWeek = screen.getByRole("button", { name: "This Week" });
    const lastWeek = screen.getByRole("button", { name: "Last Week" });
    expect(thisWeek).toHaveAttribute("aria-pressed", "true");
    expect(lastWeek).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(lastWeek);
    expect(onWeekOffsetChange).toHaveBeenCalledWith(1);
  });

  it("hides the period selector when the parent does not wire it", () => {
    renderCard();
    expect(screen.queryByRole("button", { name: "This Week" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Last Week" })).toBeNull();
  });

  it("shows real days-utilized figures, or an honest empty state without allowance", () => {
    const { rerender } = renderCard({ leaveUsedDays: 11, leaveAvailableDays: 9 });
    expect(screen.getByText("Days used")).toBeInTheDocument();
    expect(screen.getByText("11")).toBeInTheDocument();
    expect(screen.getByText("/ 20 Days")).toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <PersonalDashboardProgressCard {...baseProps} />
      </MemoryRouter>
    );
    expect(screen.getByText("No leave allowance set")).toBeInTheDocument();
  });

  it("shows the selected week's totals from its windowed logs", () => {
    renderCard({
      weekOvertimeLogs: [
        { date: "2026-09-14", hours: 2 },
        { date: "2026-09-15", hours: 1 },
      ],
      weekStandbyLogs: [{ date: "2026-09-15", hours: 4 }],
      weekOffset: 1,
      onWeekOffsetChange: () => {},
    });

    expect(screen.getByText("Hours logged last week")).toBeInTheDocument();
    expect(screen.getByText("3h")).toBeInTheDocument();
    expect(screen.getByText("4h")).toBeInTheDocument();
  });

  it("links Log Hours to the overtime page and scopes empty text to the period", () => {
    renderCard({
      weekOvertimeLogs: [],
      weekStandbyLogs: [],
      weekOffset: 1,
      onWeekOffsetChange: () => {},
    });

    expect(screen.getByRole("link", { name: "Log Hours" })).toHaveAttribute("href", "/overtime");
    expect(screen.getByText("No overtime or standby hours logged last week.")).toBeInTheDocument();
  });

  it("does not use current-period totals as selected-week totals", () => {
    renderCard({
      personalOvertimeHours: "0.00" as unknown as number,
      personalStandbyHours: 2.5,
      weekOvertimeLogs: [{ date: "2026-09-14", hours: 3 }],
      weekStandbyLogs: [{ date: "2026-09-15", hours: 4 }],
    });

    expect(screen.getByText("3h")).toBeInTheDocument();
    expect(screen.getByText("4h")).toBeInTheDocument();
    expect(screen.queryByText("0.00h")).toBeNull();
    expect(screen.queryByText("2.5h")).toBeNull();
  });

  it("renders a weekly overtime/standby bar chart from the passed logs", () => {
    const { container } = renderCard({
      weekOvertimeLogs: [{ date: "2026-09-14", hours: 2 }],
      weekStandbyLogs: [{ date: "2026-09-15", hours: 1 }],
      // Pin the week: without it the card uses today, and the fixed log dates
      // above fall outside the current week once the calendar moves on.
      weekReferenceDate: "2026-09-16",
    });

    expect(container.querySelector('[data-testid="weekly-hours-chart"]')).toBeInTheDocument();
  });

  it("shows an empty state instead of a blank chart when no hours logged this week", () => {
    const { getByText, container } = renderCard({
      weekOvertimeLogs: [],
      weekStandbyLogs: [],
    });

    expect(getByText("No overtime or standby hours logged this week.")).toBeInTheDocument();
    expect(container.querySelector('[data-testid="weekly-hours-chart"]')).toBeNull();
  });
});

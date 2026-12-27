import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TicketKPIHeader } from "./TicketKPIHeader";

const baseProps = {
  viewMode: "month" as const,
  selectedYear: 2026,
  onViewModeChange: vi.fn(),
  onYearChange: vi.fn(),
  selectedMonth: "2026-03-01",
  onMonthChange: vi.fn(),
  onBack: vi.fn(),
};

describe("TicketKPIHeader", () => {
  it("renders period toggle and month selector on the own page", () => {
    render(<TicketKPIHeader {...baseProps} isFilteredView={false} />);
    expect(screen.getByRole("button", { name: "Monthly" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Yearly" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Performance month" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /back to team/i })).not.toBeInTheDocument();
  });

  it("renders Back to Team and member name when viewing a member", () => {
    render(<TicketKPIHeader {...baseProps} isFilteredView memberName="Ana" />);
    expect(screen.getByRole("button", { name: /back to team/i })).toBeInTheDocument();
    expect(screen.getByText("Ana")).toBeInTheDocument();
  });
  it.each([
    { direction: "Previous", edgeId: 7, edgeName: "Ana" },
    { direction: "Next", edgeId: 9, edgeName: "Casey" },
  ])(
    "keeps $direction focused and unavailable when stepping to $edgeName",
    ({ direction, edgeId, edgeName }) => {
      const members = [
        { id: 7, name: "Ana" },
        { id: 8, name: "Bob" },
        { id: 9, name: "Casey" },
      ];
      const onMemberChange = vi.fn();
      const navigationProps = { members, onMemberChange };
      const { rerender } = render(
        <TicketKPIHeader {...baseProps} {...navigationProps} isFilteredView memberId={8} />
      );
      const stepper = screen.getByRole("button", { name: `${direction} member` });
      stepper.focus();
      fireEvent.click(stepper);
      rerender(
        <TicketKPIHeader {...baseProps} {...navigationProps} isFilteredView memberId={edgeId} />
      );
      expect(screen.getByRole("combobox", { name: "Team member" })).toHaveTextContent(edgeName);
      expect(stepper).toHaveFocus();
      expect(stepper).not.toBeDisabled();
      expect(stepper).toHaveAttribute("aria-disabled", "true");
      fireEvent.click(stepper);
      expect(onMemberChange).toHaveBeenCalledExactlyOnceWith(edgeId);
      rerender(<TicketKPIHeader {...baseProps} isFilteredView={false} />);
      expect(screen.queryByRole("combobox", { name: "Team member" })).toBeNull();
    }
  );

  it("shows the member's initials and their position among the team", () => {
    render(
      <TicketKPIHeader
        {...baseProps}
        isFilteredView
        memberName="Bob Stone"
        memberId={8}
        members={[
          { id: 7, name: "Ana" },
          { id: 8, name: "Bob Stone" },
        ]}
        onMemberChange={vi.fn()}
      />
    );
    expect(screen.getByText("BS")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByText("2 / 2")).toBeInTheDocument();
  });
});

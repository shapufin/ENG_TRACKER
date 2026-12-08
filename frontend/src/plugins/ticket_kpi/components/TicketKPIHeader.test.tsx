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
  onUpload: vi.fn(),
  onBack: vi.fn(),
};

describe("TicketKPIHeader", () => {
  it("offers the year pack on the own page and on a member's page", () => {
    const { rerender } = render(<TicketKPIHeader {...baseProps} isFilteredView={false} />);
    expect(screen.getByRole("button", { name: "Download year pack" })).toBeInTheDocument();
    rerender(<TicketKPIHeader {...baseProps} isFilteredView memberId={42} memberName="Ana" />);
    expect(screen.getByRole("button", { name: "Download year pack" })).toBeInTheDocument();
  });

  it("offers Import Tickets on the user's own dashboard", () => {
    render(<TicketKPIHeader {...baseProps} isFilteredView={false} />);
    expect(screen.getByRole("button", { name: /import tickets/i })).toBeInTheDocument();
  });

  it("hides the import button while someone who may not import views a member", () => {
    render(<TicketKPIHeader {...baseProps} isFilteredView memberName="Ana" />);
    expect(screen.queryByRole("button", { name: /import/i })).not.toBeInTheDocument();
  });

  it("offers Import for member to a leader viewing a member", () => {
    render(<TicketKPIHeader {...baseProps} isFilteredView memberName="Ana" canImportForMember />);
    expect(screen.getByRole("button", { name: /import for member/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /import tickets/i })).not.toBeInTheDocument();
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
});

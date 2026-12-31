import React from "react";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { FlagAbsenceDialog } from "./FlagAbsenceDialog";
import { tlScorecardService } from "../services/tlScorecardService";

// Radix Select is unreliable to drive via fireEvent in JSDOM, so render it flat:
// the trigger is a labelled combobox and each item is an option that calls onValueChange.
vi.mock("@/components/ui/select", () => {
  const Ctx = React.createContext<{ onValueChange?: (v: string) => void }>({});
  return {
    Select: ({
      children,
      onValueChange,
    }: {
      children: React.ReactNode;
      onValueChange?: (v: string) => void;
    }) => <Ctx.Provider value={{ onValueChange }}>{children}</Ctx.Provider>,
    SelectContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    SelectItem: ({ value, children }: { value: string; children: React.ReactNode }) => {
      const ctx = React.useContext(Ctx);
      return (
        <button type="button" role="option" onClick={() => ctx.onValueChange?.(value)}>
          {children}
        </button>
      );
    },
    SelectTrigger: ({ id, children }: { id?: string; children: React.ReactNode }) => (
      <button type="button" role="combobox" id={id}>
        {children}
      </button>
    ),
    SelectValue: ({ placeholder }: { placeholder?: string }) => <span>{placeholder}</span>,
  };
});

vi.mock("../services/tlScorecardService", () => ({
  tlScorecardService: {
    getTeamMembers: vi.fn(),
  },
}));

const MEMBER = { id: 20, username: "member1", full_name: "Member One" };

describe("FlagAbsenceDialog", () => {
  it("disables submit until a team member is selected", async () => {
    (tlScorecardService.getTeamMembers as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: [MEMBER],
    });
    render(<FlagAbsenceDialog open onOpenChange={() => {}} onCreate={vi.fn()} />);

    await waitFor(() => expect(screen.getByText("Member One")).toBeInTheDocument());
    expect(screen.getByRole("button", { name: /flag absence/i })).toBeDisabled();

    fireEvent.click(screen.getByRole("option", { name: "Member One" }));
    expect(screen.getByRole("button", { name: /flag absence/i })).not.toBeDisabled();
  });

  it("submits employee, date, and reason", async () => {
    (tlScorecardService.getTeamMembers as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: [MEMBER],
    });
    const onCreate = vi.fn().mockResolvedValue(undefined);
    render(<FlagAbsenceDialog open onOpenChange={() => {}} onCreate={onCreate} />);

    await waitFor(() => expect(screen.getByText("Member One")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("option", { name: "Member One" }));
    fireEvent.change(screen.getByLabelText("Reason (if known)"), {
      target: { value: "No contact" },
    });
    fireEvent.change(screen.getByLabelText("Reference link"), {
      target: { value: "https://example.com/absence" },
    });
    fireEvent.click(screen.getByRole("button", { name: /flag absence/i }));

    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    expect(onCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        employee: 20,
        reason: "No contact",
        reference_url: "https://example.com/absence",
      })
    );
  });

  it("defaults to today in the business time zone, not UTC", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-31T23:30:00Z"));
    try {
      (tlScorecardService.getTeamMembers as ReturnType<typeof vi.fn>).mockResolvedValue({
        data: [],
      });
      render(<FlagAbsenceDialog open onOpenChange={() => {}} onCreate={vi.fn()} />);
      expect(screen.getByDisplayValue("2027-01-01")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});

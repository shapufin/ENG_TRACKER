import React from "react";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { LogMeetingDialog } from "./LogMeetingDialog";
import { userService } from "@/services/userService";
import { tlScorecardService } from "../services/tlScorecardService";
import type { Meeting } from "../types/tlScorecard";

// Radix Checkbox measures itself; jsdom has no ResizeObserver.
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
);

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

const auth = vi.hoisted(() => ({
  teams: [{ id: 5, name: "Team A" }] as { id: number; name: string }[],
}));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { id: 1, username: "leader", teams: auth.teams } }),
}));

vi.mock("@/services/userService", () => ({
  userService: {
    getMyTeamMembers: vi.fn(),
    getItalianTeamLeaders: vi.fn(),
  },
}));

vi.mock("../services/tlScorecardService", () => ({
  tlScorecardService: { getMyProjectManager: vi.fn() },
}));

const MEMBER = { id: 10, user: { id: 20, username: "member1", full_name: "Member One" } };
const ITALY_TL = {
  id: 77,
  username: "tl_it",
  full_name: "Italy Lead",
  team_name: null,
  member_count: 4,
};

const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const pick = (label: string) => fireEvent.click(screen.getByRole("option", { name: label }));

describe("LogMeetingDialog", () => {
  beforeEach(() => {
    auth.teams = [{ id: 5, name: "Team A" }];
    mocked(userService.getMyTeamMembers).mockResolvedValue([MEMBER]);
    mocked(userService.getItalianTeamLeaders).mockResolvedValue([ITALY_TL]);
    mocked(tlScorecardService.getMyProjectManager).mockResolvedValue({ name: "Pia Manager" });
  });

  it("uses the standard form width, not the confirm-prompt width", () => {
    render(<LogMeetingDialog open onOpenChange={() => {}} onCreate={vi.fn()} />);
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveClass("max-w-lg");
    expect(dialog).not.toHaveClass("max-w-md");
  });

  it("requires a counterparty for a one-on-one before allowing submit", async () => {
    render(<LogMeetingDialog open onOpenChange={() => {}} onCreate={vi.fn()} />);

    await waitFor(() =>
      expect(screen.getByRole("option", { name: "Member One" })).toBeInTheDocument()
    );
    expect(screen.getByRole("button", { name: /log meeting/i })).toBeDisabled();

    pick("Member One");
    expect(screen.getByRole("button", { name: /log meeting/i })).not.toBeDisabled();
  });

  it("submits a one-on-one with the selected counterparty and date", async () => {
    const onCreate = vi.fn().mockResolvedValue(undefined);
    render(<LogMeetingDialog open onOpenChange={() => {}} onCreate={onCreate} />);

    await waitFor(() =>
      expect(screen.getByRole("option", { name: "Member One" })).toBeInTheDocument()
    );
    pick("Member One");
    fireEvent.click(screen.getByRole("button", { name: /log meeting/i }));

    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    expect(onCreate).toHaveBeenCalledWith(
      expect.objectContaining({ meeting_type: "one_on_one", counterparty: 20, team: null })
    );
  });

  it("offers Italy team leaders (not team members) for a TL sync", async () => {
    const onCreate = vi.fn().mockResolvedValue(undefined);
    render(<LogMeetingDialog open onOpenChange={() => {}} onCreate={onCreate} />);

    pick("Manager meeting");
    await waitFor(() =>
      expect(screen.getByRole("option", { name: "Italy Lead" })).toBeInTheDocument()
    );
    expect(screen.queryByRole("option", { name: "Member One" })).not.toBeInTheDocument();

    pick("Italy Lead");
    fireEvent.click(screen.getByRole("button", { name: /log meeting/i }));
    await waitFor(() =>
      expect(onCreate).toHaveBeenCalledWith(
        expect.objectContaining({ meeting_type: "tl_sync", counterparty: 77, team: null })
      )
    );
  });

  it("is only for the Manager meeting when the others have their own page", async () => {
    const onCreate = vi.fn().mockResolvedValue(undefined);
    render(<LogMeetingDialog open managerOnly onOpenChange={() => {}} onCreate={onCreate} />);
    expect(screen.getByRole("dialog", { name: "Log a Manager meeting" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /squad|1-on-1/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    await screen.findByRole("option", { name: "Italy Lead" });
    pick("Italy Lead");
    fireEvent.click(screen.getByRole("button", { name: /log meeting/i }));
    await waitFor(() =>
      expect(onCreate).toHaveBeenCalledWith(
        expect.objectContaining({ meeting_type: "tl_sync", counterparty: 77 })
      )
    );
  });

  it("uses the only team for a team meeting with no counterparty", async () => {
    const onCreate = vi.fn().mockResolvedValue(undefined);
    render(<LogMeetingDialog open onOpenChange={() => {}} onCreate={onCreate} />);

    pick("Squad meeting");
    expect(screen.queryByRole("combobox", { name: /team member/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /log meeting/i }));

    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    expect(onCreate).toHaveBeenCalledWith(
      expect.objectContaining({ meeting_type: "team_meeting", counterparty: null, team: 5 })
    );
  });

  it("asks which team when the leader has several instead of assuming the first", async () => {
    auth.teams = [
      { id: 5, name: "Team A" },
      { id: 6, name: "Team B" },
    ];
    const onCreate = vi.fn().mockResolvedValue(undefined);
    render(<LogMeetingDialog open onOpenChange={() => {}} onCreate={onCreate} />);

    pick("Squad meeting");
    pick("Team B");
    fireEvent.click(screen.getByRole("button", { name: /log meeting/i }));

    await waitFor(() =>
      expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({ team: 6 }))
    );
  });

  it("shows a message when the people list fails to load", async () => {
    mocked(userService.getMyTeamMembers).mockRejectedValue(new Error("boom"));
    render(<LogMeetingDialog open onOpenChange={() => {}} onCreate={vi.fn()} />);

    expect(await screen.findByRole("alert")).toHaveTextContent(/could not load/i);
  });

  it("edits date and notes of an existing meeting without asking for a counterparty", async () => {
    const initial = {
      id: 3,
      meeting_type: "one_on_one",
      organizer: 1,
      organizer_name: "Me",
      counterparty: 20,
      counterparty_name: "Member One",
      team: null,
      occurred_on: "2026-09-02",
      notes: "old",
      shared_summary: "",
      shared_at: null,
    } as Meeting;
    const onCreate = vi.fn().mockResolvedValue(undefined);
    render(
      <LogMeetingDialog
        open
        mode="edit"
        initial={initial}
        onOpenChange={() => {}}
        onCreate={onCreate}
      />
    );

    expect(screen.getByText("Edit meeting")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "new notes" } });
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() =>
      expect(onCreate).toHaveBeenCalledWith(
        expect.objectContaining({ counterparty: 20, occurred_on: "2026-09-02", notes: "new notes" })
      )
    );
  });

  it("renders the onboarding conversation checkbox only for a 1-on-1 and submits the flag", async () => {
    const onCreate = vi.fn().mockResolvedValue(undefined);
    render(<LogMeetingDialog open onOpenChange={() => {}} onCreate={onCreate} />);

    await waitFor(() =>
      expect(screen.getByRole("option", { name: "Member One" })).toBeInTheDocument()
    );
    pick("Member One");

    const checkbox = screen.getByRole("checkbox", { name: /onboarding conversation/i });
    expect(checkbox).toBeInTheDocument();
    expect(
      screen.getByText(
        "Tick when this 1-on-1 covered a new joiner's onboarding (within 14 days of their start date)."
      )
    ).toBeInTheDocument();
    expect(checkbox).not.toBeChecked();

    fireEvent.click(checkbox);
    expect(checkbox).toBeChecked();

    fireEvent.click(screen.getByRole("button", { name: /log meeting/i }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    expect(onCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        meeting_type: "one_on_one",
        onboarding_discussed: true,
      })
    );
  });

  it("omits the onboarding checkbox for TL sync and team meeting, and switching type resets the flag", async () => {
    const onCreate = vi.fn().mockResolvedValue(undefined);
    render(<LogMeetingDialog open onOpenChange={() => {}} onCreate={onCreate} />);

    await waitFor(() =>
      expect(screen.getByRole("option", { name: "Member One" })).toBeInTheDocument()
    );
    const checkbox = screen.getByRole("checkbox", { name: /onboarding conversation/i });
    fireEvent.click(checkbox);
    expect(checkbox).toBeChecked();

    // Switch to TL sync: checkbox is gone
    pick("Manager meeting");
    expect(
      screen.queryByRole("checkbox", { name: /onboarding conversation/i })
    ).not.toBeInTheDocument();

    // Switch back to 1-on-1: checkbox is present again, but reset to unchecked
    pick("1-on-1 (Individual meeting)");
    await waitFor(() =>
      expect(screen.getByRole("option", { name: "Member One" })).toBeInTheDocument()
    );
    const resetCheckbox = screen.getByRole("checkbox", { name: /onboarding conversation/i });
    expect(resetCheckbox).not.toBeChecked();

    pick("Member One");
    fireEvent.click(screen.getByRole("button", { name: /log meeting/i }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    expect(onCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        meeting_type: "one_on_one",
        onboarding_discussed: false,
      })
    );
  });

  it("pre-populates onboarding checkbox in edit mode when already flagged", () => {
    const initial = {
      id: 3,
      meeting_type: "one_on_one",
      organizer: 1,
      organizer_name: "Me",
      counterparty: 20,
      counterparty_name: "Member One",
      team: null,
      occurred_on: "2026-09-02",
      notes: "some notes",
      shared_summary: "",
      shared_at: null,
      onboarding_discussed: true,
    } as Meeting;

    render(
      <LogMeetingDialog
        open
        mode="edit"
        initial={initial}
        onOpenChange={() => {}}
        onCreate={vi.fn()}
      />
    );

    const checkbox = screen.getByRole("checkbox", { name: /onboarding conversation/i });
    expect(checkbox).toBeChecked();
  });

  it("hides the PM note when no Project Manager is paired and never sends pm_note", async () => {
    mocked(tlScorecardService.getMyProjectManager).mockResolvedValue({ name: null });
    const onCreate = vi.fn().mockResolvedValue(undefined);
    render(<LogMeetingDialog open onOpenChange={() => {}} onCreate={onCreate} />);

    await waitFor(() => expect(tlScorecardService.getMyProjectManager).toHaveBeenCalled());
    expect(screen.queryByLabelText("Note for your Project Manager")).not.toBeInTheDocument();

    await waitFor(() =>
      expect(screen.getByRole("option", { name: "Member One" })).toBeInTheDocument()
    );
    pick("Member One");
    fireEvent.click(screen.getByRole("button", { name: /log meeting/i }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    expect(onCreate.mock.calls[0][0]).not.toHaveProperty("pm_note");
  });

  it("hides the PM note when the Project Manager request fails", async () => {
    mocked(tlScorecardService.getMyProjectManager).mockRejectedValue(new Error("offline"));
    const onCreate = vi.fn().mockResolvedValue(undefined);
    render(<LogMeetingDialog open onOpenChange={() => {}} onCreate={onCreate} />);

    await waitFor(() => expect(tlScorecardService.getMyProjectManager).toHaveBeenCalled());
    expect(screen.queryByLabelText("Note for your Project Manager")).not.toBeInTheDocument();

    await waitFor(() =>
      expect(screen.getByRole("option", { name: "Member One" })).toBeInTheDocument()
    );
    pick("Member One");
    fireEvent.click(screen.getByRole("button", { name: /log meeting/i }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    expect(onCreate.mock.calls[0][0]).not.toHaveProperty("pm_note");
  });

  it("says a 1-on-1 PM note is seen only while shared, and keeps squad and Manager copy", async () => {
    render(<LogMeetingDialog open onOpenChange={() => {}} onCreate={vi.fn()} />);
    const oneOnOne = "Your Project Manager sees this only while you share this 1:1 with them.";
    const onSave =
      "Shared with Pia Manager when you save. Nobody else sees it except administrators.";

    expect(await screen.findByText(oneOnOne)).toBeInTheDocument();
    expect(screen.queryByText(onSave)).not.toBeInTheDocument();
    for (const type of ["Manager meeting", "Squad meeting"]) {
      pick(type);
      expect(screen.getByText(onSave)).toBeInTheDocument();
      expect(screen.queryByText(oneOnOne)).not.toBeInTheDocument();
    }
  });

  it("shows the PM note with its helper for every meeting type and sends it", async () => {
    const onCreate = vi.fn().mockResolvedValue(undefined);
    render(<LogMeetingDialog open onOpenChange={() => {}} onCreate={onCreate} />);

    const field = await screen.findByLabelText("Note for your Project Manager");
    expect(field).toBeInTheDocument();
    fireEvent.change(field, { target: { value: "Context for the PM" } });

    await waitFor(() =>
      expect(screen.getByRole("option", { name: "Member One" })).toBeInTheDocument()
    );
    pick("Member One");
    fireEvent.click(screen.getByRole("button", { name: /log meeting/i }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    expect(onCreate.mock.calls[0][0]).toEqual(
      expect.objectContaining({ pm_note: "Context for the PM" })
    );
  });

  it("prefills the PM note in edit mode and clears it when emptied", async () => {
    const initial = {
      id: 3,
      meeting_type: "one_on_one",
      organizer: 1,
      organizer_name: "Me",
      counterparty: 20,
      counterparty_name: "Member One",
      team: null,
      occurred_on: "2026-09-02",
      notes: "old",
      shared_summary: "",
      shared_at: null,
      pm_note: "Old note",
    } as Meeting;
    const onCreate = vi.fn().mockResolvedValue(undefined);
    render(
      <LogMeetingDialog
        open
        mode="edit"
        initial={initial}
        onOpenChange={() => {}}
        onCreate={onCreate}
      />
    );

    const field = await screen.findByLabelText("Note for your Project Manager");
    expect(field).toHaveValue("Old note");
    fireEvent.change(field, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    expect(onCreate.mock.calls[0][0]).toEqual(expect.objectContaining({ pm_note: "" }));
  });

  it("hides the PM note when staff edit someone else's meeting", async () => {
    const initial = {
      id: 3,
      meeting_type: "one_on_one",
      organizer: 99,
      organizer_name: "Somebody Else",
      counterparty: 20,
      counterparty_name: "Member One",
      team: null,
      occurred_on: "2026-09-02",
      notes: "old",
      shared_summary: "",
      shared_at: null,
      pm_note: "",
    } as Meeting;
    const onCreate = vi.fn().mockResolvedValue(undefined);
    render(
      <LogMeetingDialog
        open
        mode="edit"
        initial={initial}
        onOpenChange={() => {}}
        onCreate={onCreate}
      />
    );

    await waitFor(() => expect(tlScorecardService.getMyProjectManager).toHaveBeenCalled());
    expect(screen.queryByLabelText("Note for your Project Manager")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    expect(onCreate.mock.calls[0][0]).not.toHaveProperty("pm_note");
  });

  it("defaults the date to the Tirane business day just after midnight", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-31T23:30:00Z"));
    try {
      render(<LogMeetingDialog open onOpenChange={() => {}} onCreate={vi.fn()} />);
      expect(screen.getByLabelText(/^Date/)).toHaveValue("2026-11-01");
    } finally {
      vi.useRealTimers();
    }
  });
});

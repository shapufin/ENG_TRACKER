import React from "react";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, it, expect, vi } from "vitest";
import { RecordDetailDialog } from "./RecordDetailDialog";
import { RECORD_CONFIGS, type RecordKind, type Viewer } from "./recordKinds";
import { tlScorecardService } from "../../services/tlScorecardService";
import type { IdleFlag, Meeting, MeetingReaders } from "../../types/tlScorecard";

vi.mock("../../services/tlScorecardService", () => ({
  tlScorecardService: {
    getMeetingReaders: vi.fn(),
    shareMeetingWith: vi.fn(),
    stopSharingMeeting: vi.fn(),
  },
}));

const svc = vi.mocked(tlScorecardService);

const config = (key: RecordKind) => RECORD_CONFIGS.find((c) => c.key === key)!;

const OWNER: Viewer = { userId: 1, isStaff: false, canReview: false };

const MEETING: Meeting = {
  id: 1,
  meeting_type: "team_meeting",
  organizer: 1,
  organizer_name: "Me",
  counterparty: null,
  counterparty_name: null,
  team: 5,
  occurred_on: "2026-09-02",
  notes: "Talked about the new sprint goals\nLine two stays whole",
  shared_summary: "Goals for Q4 agreed",
  shared_at: "2026-09-03T10:00:00Z",
  attendees: [
    { id: 9, meeting: 1, user: 20, user_name: "Jane Hrbp", role: "hrbp" },
    {
      id: 10,
      meeting: 1,
      user: 21,
      user_name: "Bob Member",
      role: "member",
    },
  ],
  reference_url: "https://example.com/minutes",
  recorded_by: 1,
  recorded_by_name: "Me",
  recorded_at: "2026-09-02T12:00:00Z",
};

const IDLE: IdleFlag = {
  id: 2,
  employee: 20,
  employee_name: "Jane",
  flagged_by: 1,
  flagged_by_name: "Me",
  flagged_on: "2026-09-03",
  status: "open",
  productivity_task: "Docs",
  resolved_on: null,
  notes: "Check in weekly",
  status_updates: [
    {
      id: 1,
      flag: 2,
      week_of: "2026-09-07",
      status_note: "Still no tickets assigned",
      productivity_task_snapshot: "Docs",
      recorded_by: 1,
      recorded_by_name: "Me",
      recorded_at: "2026-09-07T09:00:00Z",
    },
  ],
};

const renderDialog = (
  kind: RecordKind,
  record: unknown,
  viewer: Viewer = OWNER,
  onLogUpdate = vi.fn()
) => {
  const onClose = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <RecordDetailDialog
        open
        config={config(kind)}
        record={record as never}
        viewer={viewer}
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        onLogUpdate={onLogUpdate}
      />
    </QueryClientProvider>
  );
  return { onClose, onLogUpdate };
};

describe("RecordDetailDialog — meetings", () => {
  it("shows the full record: type, title, untruncated private notes, shared summary and attendees", () => {
    renderDialog("meetings", MEETING);
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Squad meeting on 2026-09-02")).toBeInTheDocument();
    expect(within(dialog).getByText("Summary shared")).toBeInTheDocument();
    // Full multi-line notes, not the truncated table preview.
    expect(within(dialog).getByText(/Talked about the new sprint goals/)).toBeInTheDocument();
    // Privacy labels: private notes vs shared summary.
    expect(within(dialog).getByText(/private — visible to you/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/shared with the team/i)).toBeInTheDocument();
    // Attendees with roles; no per-attendee notes.
    expect(within(dialog).getByText("Jane Hrbp")).toBeInTheDocument();
    expect(within(dialog).getByText("Bob Member")).toBeInTheDocument();
    expect(within(dialog).getByText("HBPR")).toBeInTheDocument();
    // Reference URL becomes a link.
    expect(within(dialog).getByRole("link", { name: /example\.com\/minutes/ })).toHaveAttribute(
      "href",
      "https://example.com/minutes"
    );
    // The meetings kind has no "log weekly update" affordance.
    expect(
      within(dialog).queryByRole("button", { name: /log weekly update/i })
    ).not.toBeInTheDocument();
  });

  it("leaves out the private notes for a reader the server gives none, such as the HBPR", () => {
    renderDialog(
      "meetings",
      { ...MEETING, notes: "", reference_url: "" },
      { userId: 99, isStaff: false, canReview: true }
    );
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).queryByText(/private —/i)).not.toBeInTheDocument();
    expect(within(dialog).queryByText("No notes recorded.")).not.toBeInTheDocument();
  });

  it("shows Onboarding discussed on a 1-on-1", () => {
    const meetingWithOnboarding: Meeting = {
      ...MEETING,
      meeting_type: "one_on_one",
      onboarding_discussed: true,
    };
    renderDialog("meetings", meetingWithOnboarding);
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Onboarding discussed")).toBeInTheDocument();
    expect(within(dialog).getByText("Yes")).toBeInTheDocument();
  });

  it("hides Onboarding discussed on a team meeting or a sync", () => {
    // The flag only exists on a 1-on-1; "No" on a sync reads as a missed step.
    renderDialog("meetings", { ...MEETING, meeting_type: "tl_sync" });
    expect(screen.queryByText("Onboarding discussed")).not.toBeInTheDocument();
  });

  it("marks section captions up as level-3 headings", () => {
    renderDialog("meetings", MEETING);
    const dialog = screen.getByRole("dialog");
    for (const caption of ["With", "Notes", "Shared summary", "Attendees"]) {
      expect(within(dialog).getByRole("heading", { level: 3, name: caption })).toBeInTheDocument();
    }
    // Captions are headings, not orphaned <label> elements.
    expect(within(dialog).queryByText("Shared summary")?.closest("label")).toBeNull();
  });

  it("separates one-line facts from the long-text blocks", () => {
    renderDialog("meetings", MEETING);
    const dialog = screen.getByRole("dialog");
    // Prose lives in its own labelled section, so the eye can stop at the label.
    expect(within(dialog).getByRole("region", { name: "Notes" })).toHaveTextContent(
      /Talked about the new sprint goals/
    );
    expect(within(dialog).getByRole("region", { name: "Shared summary" })).toHaveTextContent(
      "Goals for Q4 agreed"
    );
    expect(within(dialog).getByRole("region", { name: "Attendees" })).toHaveTextContent(
      "Jane Hrbp"
    );
    // A one-line fact stays a compact field, not a section.
    expect(within(dialog).queryByRole("region", { name: "With" })).not.toBeInTheDocument();
  });

  it("renders explicit empty text instead of blank space", () => {
    renderDialog("meetings", { ...MEETING, notes: "", shared_summary: "", attendees: [] });
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("No notes recorded.")).toBeInTheDocument();
    expect(within(dialog).getByText("No summary shared yet.")).toBeInTheDocument();
    expect(within(dialog).getByText("No attendees recorded.")).toBeInTheDocument();
  });

  it("shows attendance status and general absence reason while omitting status for legacy null rows", () => {
    renderDialog("meetings", {
      ...MEETING,
      attendees: [
        { id: 1, meeting: 1, user: 20, user_name: "Ana Present", role: "member", attended: true },
        {
          id: 2,
          meeting: 1,
          user: 21,
          user_name: "Bora Away",
          role: "member",
          attended: false,
          absence_reason: "leave",
        },
        {
          id: 3,
          meeting: 1,
          user: 22,
          user_name: "Cem Legacy",
          role: "observer",
          attended: null,
        },
      ],
    });
    const dialog = screen.getByRole("dialog");
    const presentRow = within(dialog).getByText("Ana Present").closest("li")!;
    const absentRow = within(dialog).getByText("Bora Away").closest("li")!;
    const legacyRow = within(dialog).getByText("Cem Legacy").closest("li")!;
    expect(within(presentRow).getByText("Present")).toBeInTheDocument();
    expect(within(absentRow).getByText("Absent · Leave")).toBeInTheDocument();
    expect(within(legacyRow).queryByText(/Present|Absent/)).not.toBeInTheDocument();
  });
});

describe("RecordDetailDialog — idle flags", () => {
  it("shows the weekly status log and offers the log action on an own open flag", () => {
    const { onLogUpdate } = renderDialog("idle", IDLE);
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Week of 2026-09-07")).toBeInTheDocument();
    expect(within(dialog).getByText("Still no tickets assigned")).toBeInTheDocument();
    expect(within(dialog).getByText(/Task: Docs/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: /log weekly update/i }));
    expect(onLogUpdate).toHaveBeenCalledWith(IDLE);
  });

  it("hides the log action when the flag is resolved or not the viewer's", () => {
    renderDialog("idle", { ...IDLE, status: "resolved" });
    expect(screen.queryByRole("button", { name: /log weekly update/i })).not.toBeInTheDocument();
    renderDialog("idle", IDLE, { userId: 99, isStaff: false, canReview: false });
    expect(screen.queryAllByRole("button", { name: /log weekly update/i })).toHaveLength(0);
  });

  it("staff can log on someone else's flag", () => {
    renderDialog("idle", { ...IDLE, flagged_by: 9 }, { userId: 1, isStaff: true, canReview: true });
    expect(screen.getByRole("button", { name: /log weekly update/i })).toBeInTheDocument();
  });

  it("shows an empty weekly log affordance", () => {
    renderDialog("idle", { ...IDLE, status_updates: [] });
    expect(screen.getByText("No weekly updates yet.")).toBeInTheDocument();
  });
});

describe("RecordDetailDialog — other kinds", () => {
  it("PIP: private evidence notes vs shared reviewer notes", () => {
    renderDialog("pips", {
      id: 6,
      employee: 20,
      employee_name: "Jane",
      tl: 1,
      tl_name: "Me",
      status: "active",
      start_date: "2026-09-06",
      approved_by: 9,
      approved_by_name: "HR Person",
      approved_at: "2026-09-07T10:00:00Z",
      notes: "Evidence list",
      shared_notes: "Weekly check-ins agreed",
      closed_on: null,
      status_note: "",
      reference_url: "https://example.com/pip",
    });
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Evidence list")).toBeInTheDocument();
    expect(within(dialog).getByText("Weekly check-ins agreed")).toBeInTheDocument();
    expect(within(dialog).getByText(/shared with reviewers/i)).toBeInTheDocument();
    expect(within(dialog).getByText("Approved")).toBeInTheDocument();
    expect(within(dialog).getByText(/by HR Person/)).toBeInTheDocument();
  });

  it("promotion: decision note is shown without a privacy chip", () => {
    renderDialog("promotions", {
      id: 5,
      employee: 20,
      employee_name: "Jane",
      nominated_by: 1,
      nominated_by_name: "Me",
      nominated_on: "2026-09-05",
      status: "promoted",
      decided_on: "2026-09-10",
      decided_by: 9,
      decision_note: "Exceeded every goal",
      notes: "Fast learner",
    });
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Exceeded every goal")).toBeInTheDocument();
    expect(within(dialog).getByText("Fast learner")).toBeInTheDocument();
  });

  it("absence and review render their notes blocks", () => {
    renderDialog("absences", {
      id: 3,
      employee: 20,
      employee_name: "Jane",
      flagged_by: 1,
      flagged_by_name: "Me",
      absence_date: "2026-09-01",
      reason: "Sick",
      addressed_on: "2026-09-03",
      notes: "Doctor note seen",
    });
    expect(screen.getByText("Doctor note seen")).toBeInTheDocument();
    renderDialog("reviews", {
      id: 4,
      leader: 1,
      leader_name: "Me",
      period: "2026-08",
      recipient: "GM",
      delivered_on: "2026-09-04",
      notes: "Deck attached",
    });
    expect(screen.getAllByText("Deck attached")).not.toHaveLength(0);
  });
});

describe("RecordDetailDialog: sharing a 1-on-1", () => {
  const ONE_ON_ONE: Meeting = {
    ...MEETING,
    meeting_type: "one_on_one",
    counterparty: 20,
    counterparty_name: "Jane",
    team: null,
    pm_note: "Context",
  };
  const NOT_SHARED: MeetingReaders = {
    project_manager: { id: 9, name: "Pia Manager", shared_at: null },
  };
  const SHARED: MeetingReaders = {
    project_manager: { id: 9, name: "Pia Manager", shared_at: "2026-09-04T10:00:00Z" },
  };
  const sharingRegion = () => screen.getByRole("region", { name: "Who can read this 1-on-1" });
  const button = (name: string) => within(sharingRegion()).getByRole("button", { name });
  const answer = (data: MeetingReaders) => ({ data }) as never;

  beforeEach(() => {
    vi.clearAllMocks();
    svc.getMeetingReaders.mockResolvedValue(answer(NOT_SHARED));
  });

  it("shows who can read it and offers a 1-on-1 to the Project Manager only", async () => {
    renderDialog("meetings", ONE_ON_ONE);
    expect(await screen.findByText("Pia Manager cannot read it yet.")).toBeInTheDocument();
    expect(svc.getMeetingReaders).toHaveBeenCalledWith(1);
    expect(button("Share with Project Manager")).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Share with HBPR" })).not.toBeInTheDocument();
  });

  it("disables a role nobody holds, with the reason", async () => {
    svc.getMeetingReaders.mockResolvedValue(answer({ project_manager: null }));
    renderDialog("meetings", ONE_ON_ONE);
    await screen.findByText("Nobody can receive it in this role today.");
    expect(button("Share with Project Manager")).toBeDisabled();
    expect(button("Share with Project Manager")).toHaveAccessibleDescription(
      "Nobody can receive it in this role today."
    );
  });

  it("disables sharing until the employee has the minutes", async () => {
    renderDialog("meetings", { ...ONE_ON_ONE, shared_at: null });
    await screen.findByRole("button", { name: "Share with Project Manager" });
    expect(button("Share with Project Manager")).toBeDisabled();
    expect(button("Share with Project Manager")).toHaveAccessibleDescription(
      "Give the minutes to the employee first."
    );
  });

  it("offers revocation of a suspended grant in a closed year", async () => {
    svc.getMeetingReaders.mockResolvedValue(
      answer({
        ...NOT_SHARED,
        project_manager: null,
        active_grant_roles: ["project_manager"],
        sharing_blocked_reason: "2026 is closed, so its meetings are read-only.",
      })
    );
    renderDialog("meetings", ONE_ON_ONE);
    expect(await screen.findByText(/Sharing is suspended/)).toBeInTheDocument();
    expect(button("Stop sharing with Project Manager")).toBeEnabled();
  });

  it("shares with one click and shows the new reader", async () => {
    svc.shareMeetingWith.mockResolvedValue(answer(SHARED));
    renderDialog("meetings", ONE_ON_ONE);
    fireEvent.click(await screen.findByRole("button", { name: "Share with Project Manager" }));
    expect(await screen.findByText(/Pia Manager can read it/)).toBeInTheDocument();
    expect(svc.shareMeetingWith).toHaveBeenCalledWith(1, "project_manager", 9);
    expect(button("Stop sharing with Project Manager")).toBeEnabled();
  });

  it("shows the server's reason when sharing fails", async () => {
    svc.shareMeetingWith.mockRejectedValue({
      response: { data: { detail: "Share the summary with the employee first." } },
    });
    renderDialog("meetings", ONE_ON_ONE);
    fireEvent.click(await screen.findByRole("button", { name: "Share with Project Manager" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Share the summary with the employee first."
    );
  });

  it("says under Project Manager that they read the note for them too", async () => {
    renderDialog("meetings", ONE_ON_ONE);
    expect(await screen.findByText("They also read your note for them.")).toBeInTheDocument();
    expect(button("Share with Project Manager")).toHaveAccessibleDescription(
      "Pia Manager cannot read it yet. Includes discussion notes, allocation, flags and task reasons. Not your private notes. They also read your note for them."
    );
  });

  it("does not mention a note when the 1-on-1 has none", async () => {
    renderDialog("meetings", { ...ONE_ON_ONE, pm_note: "" });
    await screen.findByText("Pia Manager cannot read it yet.");
    expect(screen.queryByText("They also read your note for them.")).not.toBeInTheDocument();
  });

  it("reloads the readers after a failed share", async () => {
    svc.shareMeetingWith.mockRejectedValue({ response: { status: 409 } });
    renderDialog("meetings", ONE_ON_ONE);
    const share = await screen.findByRole("button", { name: "Share with Project Manager" });
    svc.getMeetingReaders.mockResolvedValue(answer({ project_manager: null }));
    fireEvent.click(share);
    await waitFor(() => expect(button("Share with Project Manager")).toBeDisabled());
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });

  it("reloads the readers after a failed stop", async () => {
    svc.getMeetingReaders.mockResolvedValue(answer(SHARED));
    svc.stopSharingMeeting.mockRejectedValue({ response: { status: 409 } });
    renderDialog("meetings", ONE_ON_ONE);
    fireEvent.click(
      await screen.findByRole("button", { name: "Stop sharing with Project Manager" })
    );
    const confirm = screen.getByRole("dialog", { name: "Stop sharing with Pia Manager?" });
    fireEvent.click(within(confirm).getByRole("button", { name: "Stop sharing" }));
    await waitFor(() => expect(svc.getMeetingReaders).toHaveBeenCalledTimes(2));
  });

  it("confirms before stopping, warns about downloads and closes only on success", async () => {
    svc.getMeetingReaders.mockResolvedValue(answer(SHARED));
    svc.stopSharingMeeting
      .mockRejectedValueOnce({ response: { data: { detail: "Try later." } } })
      .mockResolvedValueOnce(answer(NOT_SHARED));
    renderDialog("meetings", ONE_ON_ONE);
    fireEvent.click(
      await screen.findByRole("button", { name: "Stop sharing with Project Manager" })
    );
    expect(svc.stopSharingMeeting).not.toHaveBeenCalled();
    const confirm = screen.getByRole("dialog", { name: "Stop sharing with Pia Manager?" });
    expect(confirm).toHaveTextContent(/downloaded .* cannot be recalled/i);

    fireEvent.click(within(confirm).getByRole("button", { name: "Stop sharing" }));
    expect(await within(confirm).findByRole("alert")).toHaveTextContent("Try later.");
    expect(confirm).toBeInTheDocument();

    fireEvent.click(within(confirm).getByRole("button", { name: "Stop sharing" }));
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Stop sharing with Pia Manager?" })
      ).not.toBeInTheDocument()
    );
    expect(svc.stopSharingMeeting).toHaveBeenLastCalledWith(1, "project_manager");
    expect(screen.getByText("Pia Manager cannot read it yet.")).toBeInTheDocument();
  });

  it("offers a retry when the readers cannot be loaded", async () => {
    svc.getMeetingReaders.mockRejectedValueOnce(new Error("offline"));
    renderDialog("meetings", ONE_ON_ONE);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Pia Manager cannot read it yet.")).toBeInTheDocument();
  });

  it("offers no share of its own for a squad meeting, only to stop the one there is", async () => {
    svc.getMeetingReaders.mockResolvedValue(answer(SHARED));
    renderDialog("meetings", MEETING);
    expect(await screen.findByText("Shared with Pia Manager.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^share with/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Stop sharing with Pia Manager" })).toBeEnabled();
  });

  it("has nothing to stop on a squad meeting that Project Manager cannot read", async () => {
    svc.getMeetingReaders.mockResolvedValue(
      answer({ ...NOT_SHARED, active_grant_roles: ["project_manager"] })
    );
    renderDialog("meetings", MEETING);
    expect(await screen.findByText("Pia Manager cannot read these minutes.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /stop sharing/i })).not.toBeInTheDocument();
  });

  it("is absent for other meeting types and for staff viewing someone else's", () => {
    renderDialog("meetings", { ...MEETING, meeting_type: "tl_sync" });
    renderDialog("meetings", ONE_ON_ONE, { userId: 99, isStaff: true, canReview: true });
    expect(screen.queryByText("Who can read this 1-on-1")).not.toBeInTheDocument();
    expect(svc.getMeetingReaders).not.toHaveBeenCalled();
  });

  it("labels the PM note as readable only while shared", () => {
    renderDialog("meetings", ONE_ON_ONE);
    expect(
      screen.getByText(/your Project Manager reads it only while you share this 1-on-1/i)
    ).toBeInTheDocument();
    expect(screen.queryByText("Shared with your Project Manager")).not.toBeInTheDocument();
  });
});

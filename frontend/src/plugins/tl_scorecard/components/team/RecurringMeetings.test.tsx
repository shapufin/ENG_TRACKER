import React from "react";
import { render, screen, waitFor, fireEvent, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { RecurringMeetings } from "./RecurringMeetings";
import { tlScorecardService } from "../../services/tlScorecardService";
import { userService } from "@/services/userService";
import type { MeetingPlan } from "../../types/tlScorecard";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("../../services/tlScorecardService", () => ({
  tlScorecardService: {
    listMeetingPlans: vi.fn(),
    saveMeetingPlan: vi.fn(),
    removeMeetingPlan: vi.fn(),
    skipMeetingPlan: vi.fn(),
    createMeeting: vi.fn(),
    getMyProjectManager: vi.fn(),
  },
}));
vi.mock("@/services/userService", () => ({
  userService: { getItalianTeamLeaders: vi.fn(), getMyTeamMembers: vi.fn() },
}));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { id: 1, teams: [{ id: 5, name: "Alpha Squad" }] } }),
}));
// Today is pinned; every other date helper stays real.
vi.mock("@/lib/date-format-utils", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/date-format-utils")>();
  return { ...actual, currentBusinessDateISO: () => "2026-12-23" };
});

const mocked = <T,>(fn: T) => fn as ReturnType<typeof vi.fn>;

const plan = (overrides: Partial<MeetingPlan> = {}): MeetingPlan => ({
  id: 1,
  meeting_type: "team_meeting",
  team: 5,
  counterparty: null,
  with_name: "Alpha Squad",
  cadence: "weekly",
  cadence_day_of_week: 2,
  cadence_nth_week: null,
  cadence_display: "Weekly (Wednesday)",
  next_due_on: "2026-12-20",
  status: "overdue",
  moved_from: null,
  moved_reason: null,
  ...overrides,
});

const renderCard = (canManage = true) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <RecurringMeetings canManage={canManage} />
    </QueryClientProvider>
  );
};

const setPlans = (plans: MeetingPlan[]) =>
  mocked(tlScorecardService.listMeetingPlans).mockResolvedValue({ data: plans });

describe("RecurringMeetings", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Element.prototype.scrollIntoView = vi.fn();
    Element.prototype.hasPointerCapture = vi.fn();
    Element.prototype.releasePointerCapture = vi.fn();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
        unobserve() {}
      }
    );
    setPlans([]);
    mocked(tlScorecardService.saveMeetingPlan).mockResolvedValue({});
    mocked(tlScorecardService.removeMeetingPlan).mockResolvedValue({});
    mocked(tlScorecardService.skipMeetingPlan).mockResolvedValue({});
    mocked(tlScorecardService.createMeeting).mockResolvedValue({});
    mocked(tlScorecardService.getMyProjectManager).mockResolvedValue({ name: null });
    mocked(userService.getItalianTeamLeaders).mockResolvedValue([
      { id: 9, username: "mira", full_name: "Mira Manager", team_name: null, member_count: 3 },
    ]);
  });

  it("shows each active status with its wording, the moved note and the paused row", async () => {
    setPlans([
      plan({ id: 1, status: "overdue", moved_from: "2026-12-16", moved_reason: "holiday" }),
      plan({
        id: 2,
        status: "due",
        next_due_on: "2026-12-23",
        moved_from: "2026-12-17",
        moved_reason: "leave",
      }),
      plan({ id: 3, status: "upcoming", next_due_on: "2026-12-30" }),
      plan({ id: 4, status: "inactive", next_due_on: null }),
    ]);
    renderCard();

    expect(await screen.findByText("Overdue")).toBeInTheDocument();
    expect(screen.getByText("Due today")).toBeInTheDocument();
    expect(screen.getByText("Upcoming")).toBeInTheDocument();
    expect(screen.getByText("Moved from 16/12/2026 (public holiday)")).toBeInTheDocument();
    expect(screen.getByText("Moved from 17/12/2026 (your leave)")).toBeInTheDocument();
    expect(
      screen.getByText("Paused: the team is archived or the Manager is no longer active")
    ).toBeInTheDocument();

    // The paused plan offers only Remove.
    const pausedRow = screen.getByTestId("meeting-plan-4");
    expect(within(pausedRow).getByRole("button", { name: /remove/i })).toBeInTheDocument();
    expect(within(pausedRow).queryByRole("button", { name: /log/i })).not.toBeInTheDocument();
    expect(within(pausedRow).queryByRole("button", { name: /skip/i })).not.toBeInTheDocument();
    expect(within(pausedRow).queryByRole("button", { name: /edit/i })).not.toBeInTheDocument();
  });

  it("adds a squad plan with the exact payload", async () => {
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: /add meeting/i }));

    fireEvent.click(await screen.findByRole("combobox", { name: /meeting cadence/i }));
    fireEvent.click(await screen.findByRole("option", { name: /^weekly$/i }));
    fireEvent.click(screen.getByRole("button", { name: /save recurring meeting/i }));

    await waitFor(() => expect(tlScorecardService.saveMeetingPlan).toHaveBeenCalled());
    expect(mocked(tlScorecardService.saveMeetingPlan).mock.calls[0][0]).toEqual({
      meeting_type: "team_meeting",
      team: 5,
      counterparty: null,
      cadence: "weekly",
      cadence_day_of_week: null,
      cadence_nth_week: null,
    });
  });

  it("adds a Manager plan with the exact payload", async () => {
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: /add meeting/i }));

    fireEvent.click(screen.getByRole("combobox", { name: "Meeting" }));
    fireEvent.click(await screen.findByRole("option", { name: "Manager meeting" }));
    fireEvent.click(await screen.findByRole("combobox", { name: "Manager" }));
    fireEvent.click(await screen.findByRole("option", { name: "Mira Manager" }));
    fireEvent.click(await screen.findByRole("combobox", { name: /meeting cadence/i }));
    fireEvent.click(await screen.findByRole("option", { name: /^weekly$/i }));
    fireEvent.click(screen.getByRole("button", { name: /save recurring meeting/i }));

    await waitFor(() => expect(tlScorecardService.saveMeetingPlan).toHaveBeenCalled());
    expect(mocked(tlScorecardService.saveMeetingPlan).mock.calls[0][0]).toEqual({
      meeting_type: "tl_sync",
      team: null,
      counterparty: 9,
      cadence: "weekly",
      cadence_day_of_week: null,
      cadence_nth_week: null,
    });
  });

  it("shows a server field error beside the field and keeps the dialog open", async () => {
    mocked(tlScorecardService.saveMeetingPlan).mockRejectedValue({
      response: { data: { team: ["Choose one of your own active teams."] } },
    });
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: /add meeting/i }));
    fireEvent.click(await screen.findByRole("combobox", { name: /meeting cadence/i }));
    fireEvent.click(await screen.findByRole("option", { name: /^weekly$/i }));
    fireEvent.click(screen.getByRole("button", { name: /save recurring meeting/i }));

    expect(await screen.findByText("Choose one of your own active teams.")).toBeInTheDocument();
    expect(screen.getByText("Add recurring meeting")).toBeInTheDocument();
  });

  it("says the schedule will be replaced when the target already has a plan", async () => {
    setPlans([plan({ id: 2, team: 5 })]);
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: /add meeting/i }));

    expect(await screen.findByText("This replaces the current schedule.")).toBeInTheDocument();
  });

  it("edits only the schedule: the squad or Manager of a plan is fixed", async () => {
    setPlans([plan()]);
    mocked(tlScorecardService.saveMeetingPlan).mockResolvedValue({ data: plan() });
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: /^edit squad meeting with/i }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Alpha Squad")).toBeInTheDocument();
    expect(within(dialog).queryByLabelText(/^Squad/)).not.toBeInTheDocument();
    expect(
      within(dialog).queryByText("This replaces the current schedule.")
    ).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Save recurring meeting" }));
    await waitFor(() => expect(tlScorecardService.saveMeetingPlan).toHaveBeenCalled());
    expect(mocked(tlScorecardService.saveMeetingPlan).mock.calls[0][0]).toMatchObject({
      meeting_type: "team_meeting",
      team: plan().team,
      counterparty: null,
    });
  });

  it("skips every overdue slot with the one reason", async () => {
    setPlans([plan()]);
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: /^skip squad meeting with/i }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "Outage" } });
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Skip every overdue one" }));
    fireEvent.click(within(dialog).getByRole("button", { name: /skip meeting/i }));
    await waitFor(() =>
      expect(tlScorecardService.skipMeetingPlan).toHaveBeenCalledWith(1, "Outage", true)
    );
  });

  it("will not skip without a reason, then sends it", async () => {
    setPlans([plan({ status: "due", next_due_on: "2026-12-23" })]);
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: /^skip squad meeting with/i }));

    const submit = await screen.findByRole("button", { name: /skip meeting/i });
    expect(submit).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/reason/i), { target: { value: "On a client site" } });
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    await waitFor(() =>
      expect(tlScorecardService.skipMeetingPlan).toHaveBeenCalledWith(1, "On a client site")
    );
  });

  it("prefills a squad meeting log on its due date", async () => {
    setPlans([plan({ status: "overdue", next_due_on: "2026-12-20" })]);
    renderCard();
    fireEvent.click(
      await screen.findByRole("button", { name: "Log squad meeting with Alpha Squad" })
    );
    fireEvent.click(await screen.findByRole("button", { name: /^log meeting$/i }));

    await waitFor(() => expect(tlScorecardService.createMeeting).toHaveBeenCalled());
    expect(mocked(tlScorecardService.createMeeting).mock.calls[0][0]).toEqual(
      expect.objectContaining({
        meeting_type: "team_meeting",
        team: 5,
        counterparty: null,
        occurred_on: "2026-12-20",
      })
    );
  });

  it("prefills a Manager meeting log with the Manager", async () => {
    setPlans([
      plan({
        id: 6,
        meeting_type: "tl_sync",
        team: null,
        counterparty: 9,
        with_name: "Mira Manager",
        status: "due",
        next_due_on: "2026-12-23",
      }),
    ]);
    renderCard();
    fireEvent.click(
      await screen.findByRole("button", { name: "Log manager meeting with Mira Manager" })
    );
    fireEvent.click(await screen.findByRole("button", { name: /^log meeting$/i }));

    await waitFor(() => expect(tlScorecardService.createMeeting).toHaveBeenCalled());
    expect(mocked(tlScorecardService.createMeeting).mock.calls[0][0]).toEqual(
      expect.objectContaining({
        meeting_type: "tl_sync",
        team: null,
        counterparty: 9,
        occurred_on: "2026-12-23",
      })
    );
  });

  it("logs an upcoming plan on today, not on its future slot", async () => {
    setPlans([plan({ status: "upcoming", next_due_on: "2026-12-30" })]);
    renderCard();
    fireEvent.click(
      await screen.findByRole("button", { name: "Log squad meeting with Alpha Squad" })
    );
    fireEvent.click(await screen.findByRole("button", { name: /^log meeting$/i }));

    await waitFor(() => expect(tlScorecardService.createMeeting).toHaveBeenCalled());
    expect(mocked(tlScorecardService.createMeeting).mock.calls[0][0]).toEqual(
      expect.objectContaining({ occurred_on: "2026-12-23" })
    );
  });

  it("removes a plan only after the confirmation", async () => {
    setPlans([plan()]);
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: /remove/i }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Remove recurring meeting?")).toBeInTheDocument();
    expect(tlScorecardService.removeMeetingPlan).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
    await waitFor(() =>
      expect(mocked(tlScorecardService.removeMeetingPlan).mock.calls[0][0]).toBe(1)
    );
  });

  it("is not shown to a viewer who cannot manage the scorecard", async () => {
    renderCard(false);
    await waitFor(() => expect(screen.queryByText("Recurring meetings")).not.toBeInTheDocument());
    expect(tlScorecardService.listMeetingPlans).not.toHaveBeenCalled();
  });
});

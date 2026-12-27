import React from "react";
import { render, screen, waitFor, fireEvent, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { RecurringMeetings } from "./RecurringMeetings";
import { meetingsService } from "../../services/meetingsService";
import { tlScorecardService } from "../../services/tlScorecardService";
import { userService } from "@/services/userService";
import type { MeetingPlan } from "../../types/tlScorecard";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("../../services/tlScorecardService", () => ({
  listAllPages: vi.fn(),
  tlScorecardService: {
    listMeetingPlans: vi.fn(),
    saveMeetingPlan: vi.fn(),
    removeMeetingPlan: vi.fn(),
  },
}));
vi.mock("@/services/userService", () => ({
  userService: { getItalianTeamLeaders: vi.fn(), getMyTeamMembers: vi.fn() },
}));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { id: 1, teams: [] } }),
}));
// Today is pinned; every other date helper stays real.
vi.mock("@/lib/date-format-utils", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/date-format-utils")>();
  return { ...actual, currentBusinessDateISO: () => "2026-12-23" };
});

const mocked = <T,>(fn: T) => fn as ReturnType<typeof vi.fn>;

const plan = (overrides: Partial<MeetingPlan> = {}): MeetingPlan => ({
  id: 1,
  meeting_type: "tl_sync",
  team: null,
  counterparty: 9,
  with_name: "Mira Manager",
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

const renderCard = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <RecurringMeetings />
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
    vi.spyOn(meetingsService, "startOptions").mockResolvedValue({
      has_squad_members: true,
      final_months: [],
    });
    mocked(tlScorecardService.saveMeetingPlan).mockResolvedValue({});
    mocked(tlScorecardService.removeMeetingPlan).mockResolvedValue({});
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
    expect(screen.getByText("Paused: the Manager is no longer active")).toBeInTheDocument();

    // The paused plan offers only Remove.
    const pausedRow = screen.getByTestId("meeting-plan-4");
    expect(within(pausedRow).getByRole("button", { name: /remove/i })).toBeInTheDocument();
    expect(within(pausedRow).queryByRole("button", { name: /log/i })).not.toBeInTheDocument();
    expect(within(pausedRow).queryByRole("button", { name: /skip/i })).not.toBeInTheDocument();
    expect(within(pausedRow).queryByRole("button", { name: /edit/i })).not.toBeInTheDocument();
  });

  it("leaves the squad plan to the Squad Meeting tab", async () => {
    setPlans([plan({ id: 5, meeting_type: "team_meeting", counterparty: null })]);
    renderCard();
    expect(await screen.findByText("No recurring meetings yet")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /add meeting/i }));
    expect(screen.queryByRole("combobox", { name: "Meeting" })).not.toBeInTheDocument();
  });

  it("adds a Manager plan with the exact payload", async () => {
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: /add meeting/i }));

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

  const pickMira = async () => {
    fireEvent.click(await screen.findByRole("combobox", { name: "Manager" }));
    fireEvent.click(await screen.findByRole("option", { name: "Mira Manager" }));
  };

  it("shows a server field error beside the field and keeps the dialog open", async () => {
    mocked(tlScorecardService.saveMeetingPlan).mockRejectedValue({
      response: { data: { counterparty: ["Not an active Manager."] } },
    });
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: /add meeting/i }));
    await pickMira();
    fireEvent.click(await screen.findByRole("combobox", { name: /meeting cadence/i }));
    fireEvent.click(await screen.findByRole("option", { name: /^weekly$/i }));
    fireEvent.click(screen.getByRole("button", { name: /save recurring meeting/i }));

    expect(await screen.findByText("Not an active Manager.")).toBeInTheDocument();
    expect(screen.getByText("Add recurring meeting")).toBeInTheDocument();
  });

  it("says the schedule will be replaced when the target already has a plan", async () => {
    setPlans([plan({ id: 2 })]);
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: /add meeting/i }));
    await pickMira();

    expect(await screen.findByText("This replaces the current schedule.")).toBeInTheDocument();
  });

  it("edits only the schedule: the Manager of a plan is fixed", async () => {
    setPlans([plan()]);
    mocked(tlScorecardService.saveMeetingPlan).mockResolvedValue({ data: plan() });
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: /^edit manager meeting with/i }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Mira Manager")).toBeInTheDocument();
    expect(within(dialog).queryByLabelText(/^Squad/)).not.toBeInTheDocument();
    expect(
      within(dialog).queryByText("This replaces the current schedule.")
    ).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Save recurring meeting" }));
    await waitFor(() => expect(tlScorecardService.saveMeetingPlan).toHaveBeenCalled());
    expect(mocked(tlScorecardService.saveMeetingPlan).mock.calls[0][0]).toMatchObject({
      meeting_type: "tl_sync",
      team: null,
      counterparty: 9,
    });
  });

  it("only schedules: starting, logging and skipping are in the list of what is due", async () => {
    setPlans([plan({ status: "overdue" })]);
    renderCard();
    await screen.findByRole("button", { name: /^edit/i });
    expect(screen.queryByRole("button", { name: /^(log|skip)/i })).not.toBeInTheDocument();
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
});

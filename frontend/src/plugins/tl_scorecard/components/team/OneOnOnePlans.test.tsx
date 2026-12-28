import React from "react";
import { render, screen, waitFor, fireEvent, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { TeamTab } from "./TeamTab";
import { currentBusinessDateISO } from "@/lib/date-format-utils";
import { meetingsService } from "../../services/meetingsService";
import { tlScorecardService } from "../../services/tlScorecardService";
import type { OneOnOnePlan, TeamMemberSummary } from "../../types/tlScorecard";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("../../services/tlScorecardService", () => ({
  tlScorecardService: {
    getTeamMembers: vi.fn(),
    setOneOnOnePlans: vi.fn(),
    clearOneOnOnePlans: vi.fn(),
    skipOneOnOne: vi.fn(),
    createMeeting: vi.fn(),
    listMeetingPlans: vi.fn(),
  },
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { teams: [] } }) }));

const PLAN: OneOnOnePlan = {
  cadence: "weekly",
  cadence_day_of_week: 2,
  cadence_nth_week: null,
  cadence_display: "Weekly (Wednesday)",
  next_due_on: "2026-11-18",
  status: "overdue",
  moved_from: "2026-11-11",
  moved_reason: "holiday",
};

const member = (id: number, name: string, plan: OneOnOnePlan | null): TeamMemberSummary => ({
  id,
  full_name: name,
  username: name.toLowerCase().replace(" ", "."),
  email: `${id}@example.com`,
  seniority_level: null,
  wage: { gross_monthly: null, effective_from: null, status: "missing" },
  leave: {
    total_days: "20.0",
    used_days: "0.0",
    pending_days: "0.0",
    available_days: "20.0",
    upcoming: [],
  },
  epr: {
    year: 2026,
    goal_count: 0,
    goal_setting_done: false,
    mid_year_done: false,
    final_review_done: false,
    next_stage: "goal_setting",
  },
  governance: {
    open_pip: false,
    pip_status: null,
    open_idle_flags: 0,
    open_absences: 0,
    pending_promotion: false,
  },
  meetings: { last_one_on_one_on: null, plan },
});

const renderTab = (canHold = false) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <TeamTab canHold={canHold} />
      </MemoryRouter>
    </QueryClientProvider>
  );
};

describe("TeamTab 1-on-1 schedule", () => {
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
    (tlScorecardService.getTeamMembers as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: [member(1, "Ana Planned", PLAN), member(2, "Bora Unplanned", null)],
    });
    (tlScorecardService.setOneOnOnePlans as ReturnType<typeof vi.fn>).mockResolvedValue({});
    (tlScorecardService.createMeeting as ReturnType<typeof vi.fn>).mockResolvedValue({});
    (tlScorecardService.skipOneOnOne as ReturnType<typeof vi.fn>).mockResolvedValue({});
    (tlScorecardService.clearOneOnOnePlans as ReturnType<typeof vi.fn>).mockResolvedValue({});
    (tlScorecardService.listMeetingPlans as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: [],
    });
  });

  it("shows the next date with its status, and Not set when there is no schedule", async () => {
    renderTab();
    expect(await screen.findByText("18/11/2026")).toBeInTheDocument();
    expect(screen.getAllByText("Overdue").length).toBeGreaterThan(0);
    expect(screen.getByText("Not set")).toBeInTheDocument();
  });

  it("saves a schedule for the people ticked in the dialog", async () => {
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: /set recurring 1-on-1/i }));
    // Dialog opens with everyone ticked; pick a cadence and save.
    fireEvent.click(await screen.findByRole("combobox", { name: /meeting cadence/i }));
    fireEvent.click(await screen.findByRole("option", { name: /^weekly$/i }));
    fireEvent.click(screen.getByRole("button", { name: /save recurring 1-on-1/i }));
    await waitFor(() => expect(tlScorecardService.setOneOnOnePlans).toHaveBeenCalled());
    const body = (tlScorecardService.setOneOnOnePlans as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(body.employee_ids).toEqual([1, 2]);
    expect(body.cadence).toBe("weekly");
  });

  it("a Line Manager starts the meeting on its own page, from the row or the panel", async () => {
    const start = vi.spyOn(meetingsService, "start").mockResolvedValue({ id: 7 } as never);
    renderTab(true);
    expect(screen.queryByRole("button", { name: /^log/i })).not.toBeInTheDocument();
    fireEvent.click(
      await screen.findByRole("button", { name: "Start 1-on-1 with Bora Unplanned" })
    );
    // Nothing starts by a slip of the finger: the dialog names the person first.
    const dialog = await screen.findByRole("dialog", { name: /start a meeting/i });
    expect(start).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Start meeting" }));
    await waitFor(() =>
      expect(start).toHaveBeenCalledWith({ meeting_type: "one_on_one", counterparty: 2 })
    );
    expect(tlScorecardService.createMeeting).not.toHaveBeenCalled();
  });

  it("the panel of a Line Manager offers Start, not the old form", async () => {
    renderTab(true);
    fireEvent.click(await screen.findByText("Ana Planned"));
    fireEvent.click(await screen.findByRole("button", { name: "Start 1-on-1" }));
    expect(await screen.findByRole("dialog", { name: /start a meeting/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Log 1-on-1" })).not.toBeInTheDocument();
  });

  it("logs a meeting straight from the row, without opening the detail panel", async () => {
    const refreshed = vi.spyOn(QueryClient.prototype, "invalidateQueries");
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "Log meeting with Bora Unplanned" }));
    // A person with no schedule can be logged too; the dialog is a 1-on-1 with them, dated today.
    expect(await screen.findByRole("dialog", { name: /log a meeting/i })).toBeInTheDocument();
    expect(screen.queryByText("Schedule")).not.toBeInTheDocument(); // detail panel stayed closed
    fireEvent.click(screen.getByRole("button", { name: /^log meeting$/i }));
    await waitFor(() => expect(tlScorecardService.createMeeting).toHaveBeenCalled());
    const body = (tlScorecardService.createMeeting as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(body.counterparty).toBe(2);
    expect(body.meeting_type).toBe("one_on_one");
    // The Records and Meetings tabs list it too.
    await waitFor(() =>
      expect(refreshed.mock.calls.map(([filter]) => filter?.queryKey?.[1])).toEqual(
        expect.arrayContaining(["records", "meeting-plans"])
      )
    );
    refreshed.mockRestore();
  });

  it("a planned person's row log is dated on the due slot", async () => {
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "Log meeting with Ana Planned" }));
    fireEvent.click(await screen.findByRole("button", { name: /^log meeting$/i }));
    await waitFor(() => expect(tlScorecardService.createMeeting).toHaveBeenCalled());
    const body = (tlScorecardService.createMeeting as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(body.counterparty).toBe(1);
    expect(body.occurred_on).toBe("2026-11-18");
  });

  it("logging an upcoming slot is dated today, and no later date can be picked", async () => {
    const plan: OneOnOnePlan = {
      ...PLAN,
      next_due_on: "2099-01-07",
      status: "upcoming",
      moved_from: null,
      moved_reason: null,
    };
    vi.mocked(tlScorecardService.getTeamMembers).mockResolvedValue({
      data: [member(1, "Ana Planned", plan)],
    } as never);
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "Log meeting with Ana Planned" }));
    const today = currentBusinessDateISO();
    expect(await screen.findByLabelText(/^date/i)).toHaveAttribute("max", today);
    fireEvent.click(screen.getByRole("button", { name: /^log meeting$/i }));
    await waitFor(() => expect(tlScorecardService.createMeeting).toHaveBeenCalled());
    const calls = vi.mocked(tlScorecardService.createMeeting).mock.calls;
    expect(calls[calls.length - 1][0].occurred_on).toBe(today);
  });

  it("will not skip without a reason, then sends it", async () => {
    renderTab();
    fireEvent.click(await screen.findByText("Ana Planned"));
    expect(
      await screen.findByText(/moved from 11\/11\/2026 \(public holiday\)/i)
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    const submit = await screen.findByRole("button", { name: /skip 1-on-1/i });
    expect(submit).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/reason/i), { target: { value: "On a client site" } });
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    await waitFor(() =>
      expect(tlScorecardService.skipOneOnOne).toHaveBeenCalledWith({
        employee: 1,
        reason: "On a client site",
        due_on: "2026-11-18",
      })
    );
  });

  it("skips every overdue slot at once when the box is ticked", async () => {
    renderTab();
    fireEvent.click(await screen.findByText("Ana Planned"));
    fireEvent.click(await screen.findByRole("button", { name: "Skip" }));
    fireEvent.change(await screen.findByLabelText(/reason/i), { target: { value: "Crunch" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /skip all overdue/i }));
    fireEvent.click(screen.getByRole("button", { name: /skip 1-on-1/i }));
    await waitFor(() =>
      expect(tlScorecardService.skipOneOnOne).toHaveBeenCalledWith({
        employee: 1,
        reason: "Crunch",
        due_on: "2026-11-18",
        all_due: true,
      })
    );
  });

  it("closes the skip dialog and reads the team again when the slot is no longer due", async () => {
    vi.mocked(tlScorecardService.skipOneOnOne).mockRejectedValue({ response: { status: 409 } });
    renderTab();
    fireEvent.click(await screen.findByText("Ana Planned"));
    fireEvent.click(await screen.findByRole("button", { name: "Skip" }));
    fireEvent.change(await screen.findByLabelText(/reason/i), { target: { value: "Outage" } });
    const reads = vi.mocked(tlScorecardService.getTeamMembers).mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: /skip 1-on-1/i }));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /skip 1-on-1/i })).not.toBeInTheDocument()
    );
    await waitFor(() =>
      expect(vi.mocked(tlScorecardService.getTeamMembers).mock.calls.length).toBeGreaterThan(reads)
    );
  });

  it("the open detail panel shows the new next slot after a skip, without reopening it", async () => {
    const getMembers = tlScorecardService.getTeamMembers as ReturnType<typeof vi.fn>;
    renderTab();
    fireEvent.click(await screen.findByText("Ana Planned"));
    expect(
      await screen.findByText(/overdue/i, { selector: "[role=dialog] *" })
    ).toBeInTheDocument();

    // After the skip the roster comes back with the slot moved on.
    getMembers.mockResolvedValue({
      data: [
        member(1, "Ana Planned", {
          ...PLAN,
          status: "upcoming",
          next_due_on: "2026-11-25",
          moved_from: null,
          moved_reason: null,
        }),
        member(2, "Bora Unplanned", null),
      ],
    });
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    fireEvent.change(await screen.findByLabelText(/reason/i), { target: { value: "Crunch" } });
    fireEvent.click(screen.getByRole("button", { name: /skip 1-on-1/i }));

    await waitFor(() => expect(screen.getAllByText("25/11/2026").length).toBeGreaterThan(0));
    const panel = screen.getByRole("dialog");
    expect(panel).toHaveTextContent("25/11/2026");
    expect(panel).not.toHaveTextContent("Overdue");
  });

  it("offers the skip-all box only for an overdue slot", async () => {
    (tlScorecardService.getTeamMembers as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: [
        member(1, "Ana Planned", { ...PLAN, status: "due", moved_from: null, moved_reason: null }),
      ],
    });
    renderTab();
    fireEvent.click(await screen.findByText("Ana Planned"));
    fireEvent.click(await screen.findByRole("button", { name: "Skip" }));
    await screen.findByLabelText(/reason/i);
    expect(screen.queryByRole("checkbox", { name: /skip all overdue/i })).not.toBeInTheDocument();
  });

  it("offers no Skip for a slot that is not due yet", async () => {
    (tlScorecardService.getTeamMembers as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: [
        member(1, "Ana Planned", {
          ...PLAN,
          status: "upcoming",
          moved_from: null,
          moved_reason: null,
        }),
      ],
    });
    renderTab();
    fireEvent.click(await screen.findByText("Ana Planned"));
    expect(await screen.findByRole("button", { name: /log 1-on-1/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Skip" })).not.toBeInTheDocument();
  });
});

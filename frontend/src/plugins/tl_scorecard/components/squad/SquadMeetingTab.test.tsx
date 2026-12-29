import React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { meetingsService } from "../../services/meetingsService";
import { tlScorecardService } from "../../services/tlScorecardService";
import type { HbprEvidence, HbprPartnership, SquadMeetingRow } from "../../types/tlScorecard";
import { SquadMeetingTab } from "./SquadMeetingTab";

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: 1 } }) }));
vi.mock("@/context/PermissionContext", () => ({ usePermissions: () => ({ isAdmin: false }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const PARTNERSHIP: HbprPartnership = {
  reporting_year: 2026,
  assignment: {
    id: 11,
    hbpr: { id: 5, name: "Elda Partner" },
    cadence: "weekly",
    cadence_missing: false,
    cadence_day_of_week: 0,
    cadence_nth_week: null,
    can_edit_cadence: true,
    effective_from: "2026-01-01",
    last_meeting_on: null,
    next_due_on: "2026-12-14",
    cadence_status: "overdue",
    epr_mid_year: false,
    epr_year_end: false,
    evidence_count: 1,
    last_evidence_on: null,
  },
};

const row = (over: Partial<SquadMeetingRow>): SquadMeetingRow => ({
  source: "meeting",
  id: 13,
  date: "2026-12-07",
  leader: 1,
  leader_name: "Lea Lead",
  status: "held",
  attendance: null,
  shared_summary: "",
  action_items: "",
  cancel_reason: "",
  ...over,
});

const person = (user: number, attended: boolean | null, role = "member") => ({
  user,
  user_name: `P${user}`,
  role,
  attended,
  absence_reason: "",
});

const ROWS: SquadMeetingRow[] = [
  row({ attendance: [person(5, true), person(6, false), person(9, null, "hrbp")] }),
  // The same id from another source is another row.
  row({
    source: "earlier",
    date: "2026-11-02",
    shared_summary: "Old notes",
    action_items: "Ask IT",
  }),
  row({ source: "skipped", date: "2026-10-05", status: "skipped", cancel_reason: "Bank holiday" }),
];

const epr: HbprEvidence = {
  id: 3,
  assignment: 11,
  albanian_tl: 1,
  albanian_tl_name: "Lea Lead",
  hbpr: 5,
  cadence: "weekly",
  kind: "epr_mid_year",
  kind_display: "Mid-year",
  status: "held",
  cancel_reason: "",
  occurred_on: "2026-06-01",
  reporting_year: 2026,
  shared_summary: "Calibrated.",
  action_items: "",
  reference_url: "",
  recorded_by: 1,
  recorded_by_name: "Lea Lead",
  updated_by: null,
  updated_by_name: null,
  next_due_on: null,
  cadence_status: "on_track",
  created_at: "2026-06-01T10:00:00Z",
  updated_at: "2026-06-01T10:00:00Z",
};

const Where: React.FC = () => <p data-testid="where">{useLocation().pathname}</p>;

const show = (over: Partial<React.ComponentProps<typeof SquadMeetingTab>> = {}) => {
  const onCreate = vi.fn().mockResolvedValue(undefined);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/tl-scorecard"]}>
        <Where />
        <Routes>
          <Route
            path="/tl-scorecard"
            element={
              <SquadMeetingTab
                leaderId={1}
                canStart
                canPlan
                canAuthor
                year={2026}
                partnership={PARTNERSHIP}
                isLoading={false}
                isError={false}
                onRetry={vi.fn()}
                evidence={[epr]}
                onCreate={onCreate}
                onUpdate={vi.fn()}
                onUpdateCadence={vi.fn()}
                loadEvidencePack={vi.fn()}
                {...over}
              />
            }
          />
          <Route path="*" element={null} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
  return { onCreate };
};
const where = () => screen.getByTestId("where").textContent;
const history = () => screen.findByRole("region", { name: "Meeting history" });

beforeEach(() => {
  vi.restoreAllMocks();
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
      unobserve() {}
    }
  );
  vi.spyOn(meetingsService, "squadMeetings").mockResolvedValue({
    count: ROWS.length,
    next: null,
    previous: null,
    results: ROWS,
  });
  vi.spyOn(meetingsService, "startOptions").mockResolvedValue({
    has_squad_members: true,
    final_months: [],
  });
  vi.spyOn(meetingsService, "unfinishedTasks").mockResolvedValue({ people: {}, squad: 3 });
  vi.spyOn(meetingsService, "overview").mockResolvedValue({
    totals: { meetings: 0, shared: 0, open_actions: 0, escalations: 0 },
    meetings: {},
  });
  vi.spyOn(tlScorecardService, "listMeetings").mockResolvedValue([
    {
      id: 21,
      meeting_type: "team_meeting",
      organizer: 1,
      occurred_on: "2026-12-15",
      shared_at: null,
      template_version: 1,
    },
    {
      id: 23,
      meeting_type: "team_meeting",
      organizer: 1,
      occurred_on: "2026-12-01",
      shared_at: null,
      finalised_at: "2026-12-02T11:00:00Z",
      template_version: 1,
    },
    {
      id: 22,
      meeting_type: "one_on_one",
      organizer: 1,
      occurred_on: "2026-12-15",
      shared_at: null,
    },
  ] as never);
  vi.spyOn(tlScorecardService, "listMeetingPlans").mockResolvedValue({
    data: [{ id: 8, meeting_type: "team_meeting", status: "overdue", next_due_on: "2026-12-14" }],
  } as never);
  vi.spyOn(tlScorecardService, "skipMeetingPlan").mockResolvedValue({ data: {} } as never);
});

describe("SquadMeetingTab", () => {
  it("removes the squad schedule with an HBPR assigned, after confirming", async () => {
    const remove = vi.spyOn(tlScorecardService, "removeMeetingPlan").mockResolvedValue({} as never);
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Remove schedule" }));
    expect(remove).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(remove).toHaveBeenCalled());
    expect(remove.mock.calls[0][0]).toBe(8);
  });

  it("lists one history, newest first, naming what each row is", async () => {
    show();
    const region = await history();
    expect(await within(region).findByText("1 of 2 present")).toBeInTheDocument();
    expect(meetingsService.squadMeetings).toHaveBeenCalledWith({ leader: 1, year: 2026, page: 1 });
    expect(
      within(region).getByText("Logged before squad meetings; attendance not recorded")
    ).toBeInTheDocument();
    fireEvent.click(within(region).getByText("Show notes"));
    expect(within(region).getByText("Old notes")).toBeVisible();
    expect(within(region).getByText(/Ask IT/)).toBeVisible();
    expect(within(region).getByText("Skipped")).toBeInTheDocument();
    expect(within(region).getByText(/Bank holiday/)).toBeInTheDocument();
  });

  it.each([
    [{ first_shared_at: "2026-12-02T09:00:00Z" }, "On time"],
    [{ first_shared_at: "2026-12-04T09:00:00Z" }, "Late"],
    [{ minutes_due_at: "2020-01-01T09:00:00Z" }, "Overdue"],
  ])("says how a squad meeting stands against its deadline: %o", async (extra, label) => {
    vi.mocked(meetingsService.overview).mockResolvedValue({
      totals: { meetings: 1, shared: 0, open_actions: 0, escalations: 0 },
      meetings: {
        "13": {
          signals: [],
          open_actions: 0,
          escalations: 0,
          minutes_due_at: "2026-12-03T09:00:00Z",
          first_shared_at: null,
          ...extra,
        },
      },
    });
    show();
    expect(await within(await history()).findByText(label)).toBeInTheDocument();
  });

  it("keeps the line breaks of a shared summary, and clamps it in a collapsed row", async () => {
    const summary = "Summary\nTopic type: Knowledge\nTopic: Deploy runbook";
    vi.mocked(meetingsService.squadMeetings).mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [row({ attendance: [person(5, true)], shared_summary: summary })],
    });
    show();
    const region = await history();
    const preview = await within(region).findByText((_, el) => el?.textContent === summary, {
      selector: "span",
    });
    expect(preview).toHaveClass("whitespace-pre-line", "line-clamp-2");
  });

  it("opens a meeting from its row", async () => {
    show();
    fireEvent.click(
      await screen.findByRole("button", { name: "Open squad meeting of 07/12/2026" })
    );
    await waitFor(() => expect(where()).toBe("/tl-scorecard/meetings/13"));
  });

  it("says a draft's minutes are not shared yet and opens the draft", async () => {
    show();
    const draft = await screen.findByRole("button", { name: "Open squad meeting of 15/12/2026" });
    expect(draft).toHaveTextContent("Minutes not shared yet");
    fireEvent.click(draft);
    await waitFor(() => expect(where()).toBe("/tl-scorecard/meetings/21"));
  });

  it("does not list a report released at its deadline as a draft", async () => {
    show();
    await screen.findByRole("button", { name: "Open squad meeting of 15/12/2026" });
    expect(
      screen.queryByRole("button", { name: "Open squad meeting of 01/12/2026" })
    ).not.toBeInTheDocument();
  });

  it("starts a squad meeting with all direct reports, without choosing a type", async () => {
    vi.spyOn(meetingsService, "start").mockResolvedValue({ id: 77 } as never);
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Start squad meeting" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByRole("group", { name: "Meeting type" })).not.toBeInTheDocument();
    await within(dialog).findByText("With all your direct reports.");
    expect(await within(dialog).findByText("3 unfinished tasks carry over.")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Start meeting" }));
    await waitFor(() =>
      expect(meetingsService.start).toHaveBeenCalledWith({ meeting_type: "team_meeting" })
    );
  });

  it("skips the due slot with a reason through the squad plan", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Skip with a reason" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/Reason/), { target: { value: "Outage" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Skip meeting" }));
    await waitFor(() =>
      expect(tlScorecardService.skipMeetingPlan).toHaveBeenCalledWith(
        8,
        "Outage",
        false,
        "2026-12-14"
      )
    );
  });

  it("closes the skip dialog and reads the schedule again when the slot is no longer due", async () => {
    vi.mocked(tlScorecardService.skipMeetingPlan).mockRejectedValue({ response: { status: 409 } });
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Skip with a reason" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/Reason/), { target: { value: "Outage" } });
    const invalidate = vi.spyOn(QueryClient.prototype, "invalidateQueries");
    const reads = vi.mocked(tlScorecardService.listMeetingPlans).mock.calls.length;
    fireEvent.click(within(dialog).getByRole("button", { name: "Skip meeting" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() =>
      expect(vi.mocked(tlScorecardService.listMeetingPlans).mock.calls.length).toBeGreaterThan(
        reads
      )
    );
    // The schedule card above reads the pairing, so it moves with the plan.
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["tl-scorecard", "partnership"] });
    invalidate.mockRestore();
  });

  it("keeps EPR participation apart, and logs only EPR kinds", async () => {
    const { onCreate } = show();
    const section = await screen.findByRole("region", { name: "EPR participation" });
    expect(within(section).getByText("Calibrated.")).toBeInTheDocument();
    fireEvent.click(within(section).getByRole("button", { name: "Log EPR participation" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Save entry" }));
    await waitFor(() =>
      expect(onCreate).toHaveBeenCalledWith(
        expect.objectContaining({ kind: "epr_mid_year", assignment: 11, reporting_year: 2026 })
      )
    );
    for (const gone of [/log cadence meeting/i, /mark held/i, /cancel meeting/i]) {
      expect(screen.queryByRole("button", { name: gone })).not.toBeInTheDocument();
    }
  });

  const NO_HBPR = { reporting_year: 2026, assignment: null };
  const plan = (over: object = {}) => ({
    id: 8,
    meeting_type: "team_meeting",
    counterparty: null,
    with_name: "All direct reports",
    cadence: "weekly",
    cadence_day_of_week: 1,
    cadence_nth_week: null,
    cadence_display: "Weekly on Tuesdays",
    status: "upcoming",
    next_due_on: "2026-12-22",
    moved_from: null,
    ...over,
  });

  it("without an HBPR lets a Line Manager change the squad schedule", async () => {
    vi.mocked(tlScorecardService.listMeetingPlans).mockResolvedValue({ data: [plan()] } as never);
    const save = vi
      .spyOn(tlScorecardService, "saveMeetingPlan")
      .mockResolvedValue({ data: {} } as never);
    show({ partnership: NO_HBPR });
    const card = await screen.findByRole("region", { name: "Squad schedule" });
    expect(await within(card).findByText("Weekly on Tuesdays")).toBeInTheDocument();
    expect(within(card).getByText("22/12/2026")).toBeInTheDocument();
    fireEvent.click(within(card).getByRole("button", { name: "Change schedule" }));
    const dialog = await screen.findByRole("dialog", { name: "Change squad schedule" });
    expect(within(dialog).queryByText("Manager")).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Save schedule" }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(save.mock.calls[0][0]).toEqual({
      meeting_type: "team_meeting",
      team: null,
      counterparty: null,
      cadence: "weekly",
      cadence_day_of_week: 1,
      cadence_nth_week: null,
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("without an HBPR and without a schedule offers to set one, and keeps a refusal in the dialog", async () => {
    vi.mocked(tlScorecardService.listMeetingPlans).mockResolvedValue({ data: [] } as never);
    vi.spyOn(tlScorecardService, "saveMeetingPlan").mockRejectedValue({
      response: { data: { meeting_type: ["You have no direct report."] } },
    });
    show({ partnership: NO_HBPR });
    fireEvent.click(await screen.findByRole("button", { name: "Set schedule" }));
    const dialog = await screen.findByRole("dialog", { name: "Set squad schedule" });
    fireEvent.click(within(dialog).getByRole("combobox", { name: /frequency|cadence/i }));
    fireEvent.click(await screen.findByRole("option", { name: "Weekly" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save schedule" }));
    expect(await within(dialog).findByText("You have no direct report.")).toBeInTheDocument();
  });

  it("with an HBPR keeps only the HBPR card for the schedule", async () => {
    show();
    await history();
    expect(screen.queryByRole("region", { name: "Squad schedule" })).not.toBeInTheDocument();
  });

  it("shows only the drafts of the selected year", async () => {
    show({ year: 2025 });
    await history();
    await waitFor(() => expect(meetingsService.squadMeetings).toHaveBeenCalled());
    expect(meetingsService.squadMeetings).toHaveBeenCalledWith({ leader: 1, year: 2025, page: 1 });
    expect(screen.queryByText("Minutes not shared yet")).not.toBeInTheDocument();
  });

  it("without an HBPR shows no HBPR card, no schedule and no EPR section", async () => {
    show({ partnership: { reporting_year: 2026, assignment: null }, canPlan: false });
    expect(await screen.findByRole("button", { name: "Start squad meeting" })).toBeInTheDocument();
    expect(await history()).toBeInTheDocument();
    expect(screen.queryByText("HBPR and schedule")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /schedule/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "EPR participation" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Skip with a reason" })).not.toBeInTheDocument();
    expect(tlScorecardService.listMeetingPlans).not.toHaveBeenCalled();
  });
});

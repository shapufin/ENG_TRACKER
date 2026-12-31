import React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { meetingsService } from "../../services/meetingsService";
import { tlScorecardService } from "../../services/tlScorecardService";
import { MeetingsTab } from "./MeetingsTab";
import { oneOnOne } from "./testMeetings";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/useAuth", () => ({
  // A member of no squad: what may be started comes from the API, never from here.
  useAuth: () => ({ user: { id: 1, teams: [] } }),
}));
vi.mock("@/context/PermissionContext", () => ({
  usePermissions: () => ({ isAdmin: false, isSuperuser: false }),
}));
vi.mock("@/lib/date-format-utils", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/date-format-utils")>();
  return {
    ...actual,
    currentBusinessDateISO: (now?: Date) =>
      now ? actual.currentBusinessDateISO(now) : "2026-12-23",
  };
});
vi.mock("../../services/tlScorecardService", () => ({
  listAllPages: vi.fn(),
  tlScorecardService: {
    listMeetings: vi.fn(),
    listMeetingPlans: vi.fn(),
    getTeamMembers: vi.fn(),
    skipOneOnOne: vi.fn(),
    skipMeetingPlan: vi.fn(),
    getMyProjectManager: vi.fn(),
  },
}));

const plan = (extra: object) => ({
  cadence: "weekly",
  cadence_day_of_week: 0,
  cadence_nth_week: null,
  cadence_display: "Weekly (Monday)",
  moved_from: null,
  moved_reason: null,
  ...extra,
});
const member = (id: number, full_name: string, slot: object | null) => ({
  id,
  full_name,
  meetings: { plan: slot && plan(slot) },
});
const meeting = (extra: object) => ({
  id: 1,
  meeting_type: "one_on_one",
  organizer: 1,
  counterparty: 5,
  counterparty_name: "Ana Hoxha",
  team: null,
  team_name: null,
  occurred_on: "2026-12-01",
  notes: "",
  shared_summary: "",
  shared_at: null,
  template_version: 0,
  ...extra,
});

const overviewRow = (extra: object) => ({
  signals: [],
  open_actions: 0,
  escalations: 0,
  minutes_due_at: "2026-12-03T09:00:00Z",
  first_shared_at: null,
  ...extra,
});

const Where = () => <p data-testid="where">{useLocation().pathname}</p>;
const show = (canHold = true, canPlan = canHold) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/tl-scorecard?tab=meetings"]}>
        <Where />
        <Routes>
          <Route
            path="/tl-scorecard"
            element={<MeetingsTab canHold={canHold} canPlan={canPlan} onLog={vi.fn()} />}
          />
          <Route path="*" element={null} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
};
const where = () => screen.getByTestId("where").textContent;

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
  vi.mocked(tlScorecardService.getTeamMembers).mockResolvedValue({
    data: [
      member(5, "Ana Hoxha", { next_due_on: "2026-12-21", status: "overdue" }),
      member(6, "Ben Dema", { next_due_on: "2027-02-01", status: "upcoming" }),
    ],
  } as never);
  vi.mocked(tlScorecardService.listMeetingPlans).mockResolvedValue({
    data: [
      plan({
        id: 8,
        meeting_type: "team_meeting",
        team: null,
        counterparty: null,
        with_name: "Squad V",
        next_due_on: "2026-12-14",
        status: "overdue",
      }),
      plan({
        id: 9,
        meeting_type: "tl_sync",
        team: null,
        counterparty: 4,
        with_name: "Marco",
        next_due_on: "2026-12-23",
        status: "due",
      }),
    ],
  } as never);
  vi.mocked(tlScorecardService.listMeetings).mockResolvedValue([
    meeting({ id: 11, template_version: 1 }),
    meeting({ id: 12, occurred_on: "2026-11-01", counterparty_name: "Old Row" }),
    meeting({
      id: 13,
      meeting_type: "team_meeting",
      counterparty_name: null,
      team_name: "Squad V",
    }),
    meeting({ id: 14, meeting_type: "tl_sync", counterparty_name: "Marco" }),
  ] as never);
  vi.spyOn(meetingsService, "overview").mockResolvedValue({
    totals: { meetings: 9, shared: 3, open_actions: 7, escalations: 2 },
    meetings: {
      "11": overviewRow({
        signals: [{ label: "Workload pulse", value: "4/5" }],
        open_actions: 6,
        escalations: 1,
      }),
      "13": overviewRow({ minutes_due_at: "2099-01-05T09:00:00Z" }),
    },
  });
  vi.spyOn(meetingsService, "start").mockResolvedValue(oneOnOne({ id: 77 }));
  vi.spyOn(meetingsService, "startOptions").mockResolvedValue({
    has_squad_members: true,
    final_months: ["2026-11-01"],
  });
  vi.spyOn(meetingsService, "unfinishedTasks").mockResolvedValue({ people: {}, squad: 0 });
});

describe("MeetingsTab", () => {
  it("lists what is due, the oldest first, and leaves out what is far away", async () => {
    show();
    const due = await screen.findByRole("region", { name: "Due now and next" });
    const rows = await within(due).findAllByRole("listitem");
    expect(rows.map((row) => within(row).getByRole("heading").textContent)).toEqual([
      "Ana Hoxha",
      "Marco",
    ]);
    // A Manager meeting has no template yet, so it is logged with the old form.
    expect(within(rows[1]).queryByRole("button", { name: /^start/i })).toBeNull();
    expect(within(rows[1]).getByRole("button", { name: /^log/i })).toBeInTheDocument();
    // Even a due row's Start stays secondary; the tab-level action stays primary.
    const dueStart = within(rows[0]).getByRole("button", { name: /^start/i });
    expect(dueStart.className).toContain("border-control-edge");
    expect(dueStart.className).not.toContain("bg-primary");
  });

  it("starts a due meeting and opens it", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: /start 1-on-1 with ana hoxha/i }));
    await waitFor(() => expect(where()).toBe("/tl-scorecard/meetings/77"));
    expect(meetingsService.start).toHaveBeenCalledWith({
      meeting_type: "one_on_one",
      counterparty: 5,
    });
  });

  it("skips every overdue slot with one reason", async () => {
    vi.mocked(tlScorecardService.skipOneOnOne).mockResolvedValue({ data: {} } as never);
    show();
    fireEvent.click(await screen.findByRole("button", { name: /skip 1-on-1 with ana hoxha/i }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "Outage" } });
    fireEvent.click(within(dialog).getByRole("checkbox"));
    fireEvent.click(within(dialog).getByRole("button", { name: /^skip/i }));
    await waitFor(() =>
      expect(tlScorecardService.skipOneOnOne).toHaveBeenCalledWith({
        employee: 5,
        reason: "Outage",
        due_on: "2026-12-21",
        all_due: true,
      })
    );
  });

  const enterPast = async () => {
    fireEvent.click(await screen.findByRole("button", { name: "Enter a past 1-on-1" }));
    const dialog = await screen.findByRole("dialog");
    // Start meeting is for a 1-on-1 only: squad meetings have their own tab.
    expect(within(dialog).queryByRole("group", { name: "Meeting type" })).toBeNull();
    fireEvent.click(within(dialog).getByRole("combobox"));
    fireEvent.click(await screen.findByRole("option", { name: /ana hoxha/i }));
    return dialog;
  };

  it("says per person how many unfinished tasks come along", async () => {
    vi.mocked(meetingsService.unfinishedTasks).mockResolvedValue({ people: { "5": 2 }, squad: 4 });
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Start 1-on-1" }));
    const dialog = await screen.findByRole("dialog");
    await waitFor(() => expect(meetingsService.unfinishedTasks).toHaveBeenCalledWith(undefined));
    fireEvent.click(within(dialog).getByRole("combobox"));
    expect(
      await screen.findByRole("option", { name: "Ana Hoxha · 2 unfinished tasks" })
    ).toBeInTheDocument();
    const others = screen.getAllByRole("option").filter((row) => !/Ana/.test(row.textContent!));
    others.forEach((row) => expect(row).not.toHaveTextContent(/unfinished/));
  });

  it("counts for the chosen date of a past meeting, and shows nothing while it cannot tell", async () => {
    vi.mocked(meetingsService.unfinishedTasks).mockImplementation(async (on) => {
      if (on === "2026-12-01") throw new Error("offline");
      return { people: { "5": 1 }, squad: 0 };
    });
    show();
    const dialog = await enterPast();
    const person = within(dialog).getByRole("combobox");
    expect(meetingsService.unfinishedTasks).not.toHaveBeenCalled();
    const date = within(dialog).getByLabelText(/^date/i);
    fireEvent.change(date, { target: { value: "2026-12-08" } });
    await waitFor(() => expect(person).toHaveTextContent("Ana Hoxha · 1 unfinished task"));
    expect(meetingsService.unfinishedTasks).toHaveBeenLastCalledWith("2026-12-08");
    fireEvent.change(date, { target: { value: "2026-12-01" } });
    await waitFor(() => expect(person).not.toHaveTextContent(/unfinished/));
  });

  it("enters a past 1-on-1 with its time in Tirane", async () => {
    show();
    const dialog = await enterPast();
    fireEvent.change(within(dialog).getByLabelText(/^date/i), { target: { value: "2026-12-18" } });
    fireEvent.change(within(dialog).getByLabelText(/time/i), { target: { value: "14:30" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /open meeting/i }));
    await waitFor(() =>
      expect(meetingsService.start).toHaveBeenCalledWith({
        meeting_type: "one_on_one",
        counterparty: 5,
        started_at: "2026-12-18T14:30:00+01:00",
      })
    );
  });

  it("says before it opens that a meeting of a final month cannot be deleted later", async () => {
    show();
    const dialog = await enterPast();
    const date = within(dialog).getByLabelText(/^date/i);
    fireEvent.change(date, { target: { value: "2026-12-08" } });
    expect(within(dialog).queryByText(/is final/i)).toBeNull();
    fireEvent.change(date, { target: { value: "2026-11-30" } });
    await waitFor(() =>
      expect(within(dialog).getByRole("status")).toHaveTextContent(
        "The scorecard of November 2026 is final, so this meeting cannot be deleted later."
      )
    );
  });

  it("does not open a past meeting while it cannot tell whether the month is final", async () => {
    vi.mocked(meetingsService.startOptions).mockRejectedValue(new Error("offline"));
    show();
    const dialog = await enterPast();
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(/could not load/i);
    fireEvent.change(within(dialog).getByLabelText(/^date/i), { target: { value: "2026-12-08" } });
    fireEvent.change(within(dialog).getByLabelText(/time/i), { target: { value: "10:00" } });
    expect(within(dialog).getByRole("button", { name: /open meeting/i })).toBeDisabled();
  });

  it("filters by family and opens old and new rows each in their own way", async () => {
    show();
    const table = await screen.findByRole("table");
    // The squad meeting is not listed here: it lives on the Squad Meeting tab.
    expect(within(table).getAllByRole("row")).toHaveLength(4);
    expect(within(table).queryByText("Squad V")).toBeNull();
    expect(screen.queryByRole("button", { name: "Squad" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Manager" }));
    expect(within(table).getAllByRole("row")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "1-on-1" }));
    fireEvent.click(within(table).getByText("Old Row"));
    const dialog = await screen.findByRole("dialog");
    expect(where()).toBe("/tl-scorecard");
    fireEvent.click(within(dialog).getAllByRole("button", { name: "Close" })[0]);
    fireEvent.click(within(table).getByText("Ana Hoxha"));
    await waitFor(() => expect(where()).toBe("/tl-scorecard/meetings/11"));
  });

  it("a Line Manager logs only the Manager meeting with the simple form", async () => {
    show();
    expect(await screen.findByRole("button", { name: "Log Manager meeting" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Log meeting" })).toBeNull();
  });

  it("a Manager with direct reports starts meetings but plans no squad or Manager meeting", async () => {
    vi.mocked(tlScorecardService.listMeetingPlans).mockClear();
    show(true, false);
    expect(await screen.findByRole("region", { name: "Due now and next" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start 1-on-1" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Log Manager meeting" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add meeting" })).toBeNull();
    expect(tlScorecardService.listMeetingPlans).not.toHaveBeenCalled();
  });

  it("somebody who leads nobody sees the list and nothing to start", async () => {
    show(false);
    await screen.findByRole("table");
    expect(screen.queryByRole("button", { name: /start/i })).toBeNull();
    expect(screen.queryByRole("region", { name: "Due now and next" })).toBeNull();
    expect(screen.getByRole("button", { name: "Log meeting" })).toBeInTheDocument();
  });

  it("shows the figures, and per meeting its signals and open actions", async () => {
    show();
    const strip = await screen.findByRole("region", { name: "Meeting figures" });
    expect(strip).toHaveTextContent(
      /Meetings held9Unfinished tasks7Minutes shared3Flagged for PM2/
    );
    const list = screen.getByTestId("meetings-list");
    expect(list).toContainElement(strip);
    expect(list).toContainElement(screen.getByRole("table"));
    const rows = within(screen.getByRole("table")).getAllByRole("row");
    const ana = rows.find((row) => row.textContent?.includes("Ana Hoxha"))!;
    expect(ana).toHaveTextContent("W4");
    expect(ana).toHaveTextContent("1 flagged");
    const unknown = rows.find((row) => row.textContent?.includes("Old Row"))!;
    expect(within(unknown).getAllByText("—")).toHaveLength(2);
  });

  it("still lists the meetings when the figures cannot be read", async () => {
    vi.mocked(meetingsService.overview).mockRejectedValue(new Error("offline"));
    show();
    expect(within(await screen.findByRole("table")).getAllByRole("row")).toHaveLength(4);
    expect(screen.queryByRole("region", { name: "Meeting figures" })).toBeNull();
  });

  it.each(["Start 1-on-1", "Enter a past 1-on-1"])(
    "gives the keyboard back to '%s' when its dialog closes",
    async (name) => {
      show();
      const opener = await screen.findByRole("button", { name });
      opener.focus();
      fireEvent.click(opener);
      const dialog = await screen.findByRole("dialog");
      fireEvent.keyDown(dialog, { key: "Escape" });
      await waitFor(() => expect(opener).toHaveFocus());
    }
  );
});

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
        team: 3,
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
    teams: [{ id: 3, name: "Squad V" }],
    final_months: ["2026-11-01"],
  });
});

describe("MeetingsTab", () => {
  it("lists what is due, the oldest first, and leaves out what is far away", async () => {
    show();
    const due = await screen.findByRole("region", { name: "Due now and next" });
    const rows = await within(due).findAllByRole("listitem");
    expect(rows.map((row) => within(row).getByRole("heading").textContent)).toEqual([
      "Squad V",
      "Ana Hoxha",
      "Marco",
    ]);
    // A Manager meeting has no template yet, so it is logged with the old form.
    expect(within(rows[2]).queryByRole("button", { name: /^start/i })).toBeNull();
    expect(within(rows[2]).getByRole("button", { name: /^log/i })).toBeInTheDocument();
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
    vi.mocked(tlScorecardService.skipMeetingPlan).mockResolvedValue({ data: {} } as never);
    show();
    fireEvent.click(
      await screen.findByRole("button", { name: /skip squad meeting with squad v/i })
    );
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "Outage" } });
    fireEvent.click(within(dialog).getByRole("checkbox"));
    fireEvent.click(within(dialog).getByRole("button", { name: /^skip/i }));
    await waitFor(() =>
      expect(tlScorecardService.skipMeetingPlan).toHaveBeenCalledWith(8, "Outage", true)
    );
  });

  it("enters a past meeting with its time in Tirane", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Enter a past meeting" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Squad" }));
    expect(await within(dialog).findByRole("combobox", { name: /squad/i })).toHaveTextContent(
      "Squad V"
    );
    fireEvent.change(within(dialog).getByLabelText(/date/i), { target: { value: "2026-12-08" } });
    fireEvent.change(within(dialog).getByLabelText(/time/i), { target: { value: "14:30" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /open meeting/i }));
    await waitFor(() =>
      expect(meetingsService.start).toHaveBeenCalledWith({
        meeting_type: "team_meeting",
        team: 3,
        started_at: "2026-12-08T14:30:00+01:00",
      })
    );
  });

  it("says before it opens that a meeting of a final month cannot be deleted later", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Enter a past meeting" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Squad" }));
    await within(dialog).findByRole("combobox", { name: /squad/i });
    const date = within(dialog).getByLabelText(/date/i);
    fireEvent.change(date, { target: { value: "2026-12-08" } });
    expect(within(dialog).queryByText(/is final/i)).toBeNull();
    fireEvent.change(date, { target: { value: "2026-11-30" } });
    expect(within(dialog).getByRole("status")).toHaveTextContent(
      "The scorecard of November 2026 is final, so this meeting cannot be deleted later."
    );
    fireEvent.change(within(dialog).getByLabelText(/time/i), { target: { value: "10:00" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /open meeting/i }));
    await waitFor(() => expect(meetingsService.start).toHaveBeenCalled());
  });

  it("does not open a past meeting while it cannot tell whether the month is final", async () => {
    vi.mocked(meetingsService.startOptions).mockRejectedValue(new Error("offline"));
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Enter a past meeting" }));
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(/could not load/i);
    fireEvent.click(within(dialog).getByRole("button", { name: "Squad" }));
    fireEvent.change(within(dialog).getByLabelText(/date/i), { target: { value: "2026-12-08" } });
    fireEvent.change(within(dialog).getByLabelText(/time/i), { target: { value: "10:00" } });
    expect(within(dialog).getByRole("button", { name: /open meeting/i })).toBeDisabled();
    expect(within(dialog).queryByText(/no squad/i)).toBeNull();
  });

  it("filters by family and opens old and new rows each in their own way", async () => {
    show();
    const table = await screen.findByRole("table");
    expect(within(table).getAllByRole("row")).toHaveLength(5);
    fireEvent.click(screen.getByRole("button", { name: "Squad" }));
    expect(within(table).getAllByRole("row")).toHaveLength(2);
    expect(within(table).getByText("Squad V")).toBeInTheDocument();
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
    expect(screen.getByRole("button", { name: "Start meeting" })).toBeInTheDocument();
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
    expect(strip).toHaveTextContent(/Meetings held9Open actions7Minutes shared3Escalations2/);
    const rows = within(screen.getByRole("table")).getAllByRole("row");
    const ana = rows.find((row) => row.textContent?.includes("Ana Hoxha"))!;
    expect(ana).toHaveTextContent("W4");
    expect(ana).toHaveTextContent("1 escalated");
    const squad = rows.find((row) => row.textContent?.includes("Squad V"))!;
    expect(squad).toHaveTextContent("Due 05/01/2099");
    const unknown = rows.find((row) => row.textContent?.includes("Old Row"))!;
    expect(within(unknown).getAllByText("—")).toHaveLength(2);
  });

  it.each([
    [{ first_shared_at: "2026-12-02T09:00:00Z" }, "On time"],
    [{ first_shared_at: "2026-12-04T09:00:00Z" }, "Late"],
    [{ minutes_due_at: "2020-01-01T09:00:00Z" }, "Overdue"],
  ])("says how a squad meeting stands against its deadline: %o", async (extra, label) => {
    vi.mocked(meetingsService.overview).mockResolvedValue({
      totals: { meetings: 1, shared: 0, open_actions: 0, escalations: 0 },
      meetings: { "13": overviewRow(extra) },
    });
    show();
    const table = await screen.findByRole("table");
    expect(await within(table).findByText(label)).toBeInTheDocument();
  });

  it("still lists the meetings when the figures cannot be read", async () => {
    vi.mocked(meetingsService.overview).mockRejectedValue(new Error("offline"));
    show();
    expect(within(await screen.findByRole("table")).getAllByRole("row")).toHaveLength(5);
    expect(screen.queryByRole("region", { name: "Meeting figures" })).toBeNull();
  });

  it.each(["Start meeting", "Enter a past meeting"])(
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

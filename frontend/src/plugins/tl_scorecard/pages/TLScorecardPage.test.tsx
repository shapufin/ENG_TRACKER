import React from "react";
import { render, screen, waitFor, fireEvent, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, it, expect, vi } from "vitest";
import { TLScorecardPage } from "./TLScorecardPage";
import { currentBusinessYear } from "@/lib/date-format-utils";
import { meetingsService } from "../services/meetingsService";
import { tlScorecardService } from "../services/tlScorecardService";
import { downloadBlobResponse } from "@/lib/download";
import type { Scorecard } from "../types/tlScorecard";

vi.mock("../services/tlScorecardService", () => ({
  tlScorecardService: {
    getScorecard: vi.fn(),
    getApprovalEngagementScore: vi.fn(),
    getApprovalEngagementTrend: vi.fn(),
    getEngagementSurveyTeamAverage: vi.fn(),
    getEscalations: vi.fn(),
    listPIPRecords: vi.fn(),
    listEPRCycles: vi.fn(),
    exportSummary: vi.fn(),
    getPartnership: vi.fn(),
    updatePartnershipCadence: vi.fn(),
    listHbprEvidence: vi.fn(),
    createHbprEvidence: vi.fn(),
    updateHbprEvidence: vi.fn(),
    listMeetings: vi.fn(),
    listIdleFlags: vi.fn(),
    listAbsences: vi.fn(),
    listReviewDeliveries: vi.fn(),
    listPromotionFlags: vi.fn(),
    getTeamMembers: vi.fn(),
    createMeeting: vi.fn(),
  },
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

// Radix Select is unreliable to drive via fireEvent in JSDOM: render it flat.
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

vi.mock("@/lib/download", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/download")>()),
  downloadBlobResponse: vi.fn(),
}));

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { id: 1, username: "leader", teams: [] } }),
}));

const perms = vi.hoisted(() => ({ value: { isAdmin: false } as Record<string, boolean> }));
vi.mock("@/context/PermissionContext", () => ({
  usePermissions: () => perms.value,
}));

vi.mock("@/services/userService", () => ({
  userService: {
    getMyTeamMembers: vi.fn().mockResolvedValue([]),
    getItalianTeamLeaders: vi.fn().mockResolvedValue([]),
  },
}));

const SCORECARD: Scorecard = {
  month: "2026-09-01",
  team_size: 4,
  leave: { decided_count: 3, within_2_days: 2, pct_within_2_days: 66.7, pending_at_month_end: 1 },
  overtime: { decided_count: 2, avg_turnaround_days: 1.5 },
  meetings: {
    one_on_one_compliance_pct: 75,
    one_on_one_compliant: 3,
    one_on_one_eligible: 4,
    tl_sync_count: 3,
    team_meetings_held: 1,
    team_meetings_with_hrbp: 1,
    team_meeting_notes_within_24h: 1,
  },
  idle: { open_count: 1, resolved_count: 2 },
  review_deliveries_ytd: 5,
  seniority: { junior: 1, mid: 2, senior: 1, unset: 0 },
  absences: { open_count: 1, breached_5_day_sla: 0 },
  pip: { active_count: 1, pending_approval_count: 0 },
  promotion: { promoted_count: 0, team_size: 4, promoted_pct: 0, target_pct: 3 },
  escalation_count: 0,
  tl_sync_ytd: 9,
  tl_sync_expected_ytd: 12,
  targets: { tl_sync_per_year: 45, reviews_per_year: 12, one_on_one_pct: 100, promotion_pct: 3 },
};

const REPORT = {
  id: 5,
  full_name: "Ana Hoxha",
  username: "ana",
  email: "ana@example.com",
  code: null,
  seniority_level: null,
  wage: { gross_monthly: null, effective_from: null, status: "missing" },
  leave: {
    total_days: "20",
    used_days: "0",
    pending_days: "0",
    available_days: "20",
    upcoming: [],
  },
  epr: { goal_count: 0, next_stage: "goal_setting" },
  governance: {},
  meetings: { last_one_on_one_on: null, plan: null },
};

const mockDefaults = () => {
  (tlScorecardService.getScorecard as ReturnType<typeof vi.fn>).mockResolvedValue({
    data: SCORECARD,
  });
  (tlScorecardService.getEngagementSurveyTeamAverage as ReturnType<typeof vi.fn>).mockResolvedValue(
    {
      data: { period: "2026-09", average_score: null, response_count: 0 },
    }
  );
  (tlScorecardService.getApprovalEngagementScore as ReturnType<typeof vi.fn>).mockResolvedValue({
    data: { engagement_score: 82 },
  });
  (tlScorecardService.getApprovalEngagementTrend as ReturnType<typeof vi.fn>).mockResolvedValue({
    data: [],
  });
  (tlScorecardService.getEscalations as ReturnType<typeof vi.fn>).mockResolvedValue({ data: [] });
  (tlScorecardService.listPIPRecords as ReturnType<typeof vi.fn>).mockResolvedValue([]);
  (tlScorecardService.listEPRCycles as ReturnType<typeof vi.fn>).mockResolvedValue([]);
  (tlScorecardService.exportSummary as ReturnType<typeof vi.fn>).mockResolvedValue({
    data: new Blob(["fake xlsx"]),
  });
  (tlScorecardService.getPartnership as ReturnType<typeof vi.fn>).mockResolvedValue({
    data: { reporting_year: 2026, assignment: null },
  });
  (tlScorecardService.listHbprEvidence as ReturnType<typeof vi.fn>).mockResolvedValue([]);
};

const renderPage = (
  entry = "/tl-scorecard",
  props: React.ComponentProps<typeof TLScorecardPage> = {}
) => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <TLScorecardPage {...props} />
      </MemoryRouter>
    </QueryClientProvider>
  );
};

describe("TLScorecardPage", () => {
  it("renders leave SLA, pending count, and OT turnaround from the scorecard endpoint", async () => {
    mockDefaults();

    renderPage();

    await waitFor(() => expect(screen.getByText("66.7%")).toBeInTheDocument());
    expect(screen.getByText(/average 1\.5d/)).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Team/i })).toHaveTextContent("4");
    expect(screen.getAllByText("4").length).toBeGreaterThanOrEqual(2);
  });

  describe("HBPR cadence banner on the overview", () => {
    const withBanner = (hbpr_cadence: Scorecard["hbpr_cadence"]) => {
      mockDefaults();
      (tlScorecardService.getScorecard as ReturnType<typeof vi.fn>).mockResolvedValue({
        data: { ...SCORECARD, hbpr_cadence },
      });
    };
    const BANNER = /set your squad meeting schedule/i;

    it("shows one banner when the cadence is missing and editable, without fetching the partnership", async () => {
      withBanner({ assignment_id: 11, cadence_missing: true, can_edit_cadence: true });

      renderPage();

      expect(await screen.findAllByText(BANNER)).toHaveLength(1);
      expect(tlScorecardService.getPartnership).not.toHaveBeenCalled();
    });

    it("opens the cadence dialog from the banner", async () => {
      withBanner({ assignment_id: 11, cadence_missing: true, can_edit_cadence: true });

      renderPage();
      fireEvent.click(await screen.findByRole("button", { name: /choose schedule/i }));

      expect(await screen.findByText("Set meeting schedule")).toBeInTheDocument();
    });

    it.each([
      ["the cadence is set", { assignment_id: 11, cadence_missing: false, can_edit_cadence: true }],
      [
        "the viewer cannot edit",
        { assignment_id: 11, cadence_missing: true, can_edit_cadence: false },
      ],
      ["there is no assignment", null],
    ])("is hidden when %s", async (_label, payload) => {
      withBanner(payload);

      renderPage();

      await waitFor(() => expect(screen.getByText("66.7%")).toBeInTheDocument());
      expect(screen.queryByText(BANNER)).not.toBeInTheDocument();
    });
  });

  it("explains the approval engagement score by its four components, not the sentiment KPI", async () => {
    mockDefaults();

    renderPage();

    await waitFor(() => expect(screen.getByText("8.2/10")).toBeInTheDocument());
    expect(screen.getByText("Approval engagement")).toBeInTheDocument();
    expect(screen.getByText("On-time decisions")).toBeInTheDocument();
    expect(tlScorecardService.getApprovalEngagementTrend).toHaveBeenCalledWith(
      expect.stringMatching(/^\d{4}-\d{2}-01$/)
    );
    expect(screen.getByText("Pulse survey: awaiting responses")).toBeInTheDocument();
  });

  it("scopes the approval engagement and pulse survey to the selected month", async () => {
    mockDefaults();
    // A non-current year starts at January, so a year with no snapshot must
    // stop showing the latest month's score.
    const futureYear = currentBusinessYear() + 2;
    (tlScorecardService.getApprovalEngagementScore as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: { engagement_score: null },
    });

    renderPage(`/tl-scorecard?year=${futureYear}`);

    await waitFor(() => expect(screen.getByText("66.7%")).toBeInTheDocument());
    expect(tlScorecardService.getApprovalEngagementScore).toHaveBeenCalledWith(
      `${futureYear}-01-01`
    );
    expect(tlScorecardService.getEngagementSurveyTeamAverage).toHaveBeenCalledWith(
      `${futureYear}-01`
    );
    expect(screen.queryByText("8.2/10")).not.toBeInTheDocument();
  });

  it("shows the real pulse-survey average once responses exist", async () => {
    mockDefaults();
    (
      tlScorecardService.getEngagementSurveyTeamAverage as ReturnType<typeof vi.fn>
    ).mockResolvedValue({
      data: { period: "2026-09", average_score: 8.7, response_count: 3 },
    });

    renderPage();

    await waitFor(() =>
      expect(screen.getByText("Pulse survey: 8.7/10 · 3 responses")).toBeInTheDocument()
    );
  });

  it("shows the 1-on-1 fraction, the YTD sync pace and the leave count behind the percentages", async () => {
    mockDefaults();

    renderPage();

    await waitFor(() => expect(screen.getByText("3 of 4 met · Target: 100%")).toBeInTheDocument());
    expect(screen.getByText("9 this year · target 45 · 12 needed by now")).toBeInTheDocument();
    expect(screen.getByText("2 of 3 submitted this month, decided in time")).toBeInTheDocument();
    expect(screen.getByText("Annual target 45 · about 4 a month")).toBeInTheDocument();
  });

  it("renders meeting compliance, idle, and review-delivery metrics", async () => {
    mockDefaults();

    renderPage();

    await waitFor(() => expect(screen.getByText("75%")).toBeInTheDocument());
    expect(screen.getByText("3")).toBeInTheDocument(); // Manager syncs
    expect(screen.getByText("1/1")).toBeInTheDocument(); // team meetings with HRBP
    expect(screen.getByText("5")).toBeInTheDocument(); // review deliveries YTD
  });

  it("renders governance metrics and an empty escalations state when nothing is breached", async () => {
    mockDefaults();

    renderPage();

    await waitFor(() => expect(screen.getByText("Nothing needs escalating")).toBeInTheDocument());
    expect(screen.getByText("Promotion ratio")).toBeInTheDocument();
  });

  it("renders escalation candidates when breaches exist", async () => {
    mockDefaults();
    (tlScorecardService.getEscalations as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: [
        {
          kind: "leave_pending",
          subject_id: 5,
          subject_name: "Jane Doe",
          detail: "Leave request pending 5 business days.",
          since: "2026-09-01",
        },
      ],
    });

    renderPage();

    await waitFor(() => expect(screen.getByText("Jane Doe")).toBeInTheDocument());
    expect(screen.getByText("Leave request pending 5 business days.")).toBeInTheDocument();
  });

  it("shows an error card when the scorecard fetch fails", async () => {
    mockDefaults();
    (tlScorecardService.getScorecard as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error("boom")
    );

    renderPage();

    await waitFor(() =>
      expect(screen.getByText("Couldn't load your scorecard")).toBeInTheDocument()
    );
  });

  it("downloads the Excel workbook when it is picked from the Export Summary menu", async () => {
    mockDefaults();
    renderPage();

    const buttons = await screen.findAllByRole("button", { name: "Export Summary" });
    fireEvent.pointerDown(buttons[0], { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Excel — this month" }));

    await waitFor(() =>
      expect(tlScorecardService.exportSummary).toHaveBeenCalledWith(
        expect.any(String),
        undefined,
        "xlsx",
        "month"
      )
    );
    await waitFor(() => expect(downloadBlobResponse).toHaveBeenCalledTimes(1));
  });

  it("shows a visible message, not silence, when the export fails", async () => {
    mockDefaults();
    (tlScorecardService.exportSummary as ReturnType<typeof vi.fn>).mockRejectedValue({
      response: { status: 500 },
    });
    renderPage();

    fireEvent.pointerDown((await screen.findAllByRole("button", { name: "Export Summary" }))[0], {
      button: 0,
      ctrlKey: false,
    });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Excel — this month" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/could not be exported/i);
    expect(downloadBlobResponse).not.toHaveBeenCalled();
  });

  it("offers Overview, Records and Squad Meeting tabs and keeps Overview as the default", async () => {
    mockDefaults();
    renderPage();

    await waitFor(() => expect(screen.getByText("66.7%")).toBeInTheDocument());
    expect(screen.getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "Records" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Squad Meeting" })).toBeInTheDocument();
  });

  it("opens the Records tab from the URL even when the scorecard cannot load", async () => {
    mockDefaults();
    (tlScorecardService.getScorecard as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error("boom")
    );
    (tlScorecardService.listPIPRecords as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    renderPage("/tl-scorecard?tab=records&kind=pips");

    expect(await screen.findByText("No records yet")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Records" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: /pips/i })).toHaveAttribute("aria-selected", "true");
  });

  it("shows the records description without the removed quarter badge", async () => {
    mockDefaults();
    (tlScorecardService.listPIPRecords as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    renderPage("/tl-scorecard?tab=records&kind=pips");

    expect(await screen.findByText(/Historical activity log/i)).toBeInTheDocument();
    expect(screen.queryByRole("status", { name: /Q[1-4] Active/i })).not.toBeInTheDocument();
  });

  it("shows the HBPR partnership with its cadence state", async () => {
    mockDefaults();
    perms.value = { isAdmin: false, isTeamLeader: true };
    (tlScorecardService.getPartnership as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: {
        reporting_year: 2026,
        assignment: {
          id: 11,
          hbpr: { id: 5, name: "Elda Partner" },
          cadence: "weekly",
          cadence_day_of_week: null,
          cadence_nth_week: null,
          can_edit_cadence: true,
          effective_from: "2026-01-01",
          last_meeting_on: null,
          next_due_on: "2026-01-08",
          cadence_status: "not_started",
          epr_mid_year: false,
          epr_year_end: false,
          evidence_count: 0,
          last_evidence_on: null,
        },
      },
    });

    renderPage("/tl-scorecard?tab=evidence");

    expect(await screen.findByText("HBPR and schedule")).toBeInTheDocument();
    expect(await screen.findByText("Elda Partner")).toBeInTheDocument();
    expect(screen.getAllByText("Mid-year EPR").length).toBeGreaterThan(0);
    // The Line Manager authors the EPR participation.
    expect(screen.getByRole("button", { name: "Log EPR participation" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /change schedule/i })).toBeInTheDocument();
    perms.value = { isAdmin: false };
  });

  it("gives a Line Manager without an HBPR the squad meetings and no HBPR card", async () => {
    mockDefaults();
    perms.value = { isAdmin: false, isTeamLeader: true };
    renderPage("/tl-scorecard?tab=evidence");
    expect(await screen.findByRole("button", { name: "Start squad meeting" })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("HBPR and schedule")).not.toBeInTheDocument());
    perms.value = { isAdmin: false };
  });

  it("offers a Project Manager who holds no squad no Squad Meeting tab", async () => {
    mockDefaults();
    perms.value = { isAdmin: false, isProjectManager: true };
    renderPage("/tl-scorecard?tab=evidence");
    expect(await screen.findByRole("tab", { name: "Overview" })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    expect(screen.queryByRole("tab", { name: "Squad Meeting" })).not.toBeInTheDocument();
    perms.value = { isAdmin: false };
  });

  it("does not fetch the HBPR partnership on the overview tab", async () => {
    mockDefaults();
    renderPage();

    await waitFor(() => expect(screen.getByText("66.7%")).toBeInTheDocument());
    expect(tlScorecardService.getPartnership).not.toHaveBeenCalled();
  });

  it("sends an HBPR-only user to their own workspace instead of this page", async () => {
    mockDefaults();
    perms.value = { isAdmin: false, isHBPROnly: true, isTeamLeader: false };

    renderPage();

    await waitFor(() => expect(screen.queryByText("TL Scorecard")).not.toBeInTheDocument());
    expect(tlScorecardService.getScorecard).not.toHaveBeenCalled();
    perms.value = { isAdmin: false };
  });

  it("offers a Team tab and renders the team roster from the URL", async () => {
    mockDefaults();
    (tlScorecardService.getTeamMembers as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: [],
    });
    renderPage("/tl-scorecard?tab=team");

    expect(await screen.findByRole("tab", { name: "Team" })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    expect(await screen.findByText("No team members yet")).toBeInTheDocument();
    expect(tlScorecardService.getScorecard).not.toHaveBeenCalled();
  });

  it("takes a Line Manager who logs a meeting to the Meetings tab, a Manager who leads nobody to the form", async () => {
    // The checkbox of the form measures itself; jsdom has no ResizeObserver.
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
    mockDefaults();
    perms.value = { isAdmin: false, isTeamLeader: true, isAlbanianTL: true };
    const { unmount } = renderPage("/tl-scorecard?tab=records&kind=meetings");
    fireEvent.click(await screen.findByRole("button", { name: "Log meeting" }));
    expect(await screen.findByRole("button", { name: "Start meeting" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    unmount();
    perms.value = { isAdmin: false, isTeamLeader: true, isItalianTL: true };
    renderPage("/tl-scorecard?tab=records&kind=meetings");
    fireEvent.click(await screen.findByRole("button", { name: "Log meeting" }));
    expect(await screen.findByRole("dialog", { name: "Log a meeting" })).toBeInTheDocument();
    perms.value = { isAdmin: false };
  });

  it("lets a Manager with direct reports start a meeting, on both tabs", async () => {
    mockDefaults();
    perms.value = { isAdmin: false, isTeamLeader: true, isItalianTL: true };
    vi.mocked(tlScorecardService.getTeamMembers).mockResolvedValue({ data: [REPORT] } as never);
    const { unmount } = renderPage("/tl-scorecard?tab=meetings");
    expect(await screen.findByRole("button", { name: "Start meeting" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add meeting" })).not.toBeInTheDocument();
    // The form was mounted before the reports were known; it must ask for a Manager all the same.
    fireEvent.click(screen.getByRole("button", { name: "Log Manager meeting" }));
    const form = await screen.findByRole("dialog", { name: "Log a Manager meeting" });
    expect(form.querySelector('label[for="meeting-counterparty"]')).toHaveTextContent("Manager");
    unmount();
    renderPage("/tl-scorecard?tab=team");
    expect(
      (await screen.findAllByRole("button", { name: "Start 1-on-1 with Ana Hoxha" })).length
    ).toBeGreaterThan(0);
    vi.mocked(tlScorecardService.getTeamMembers).mockResolvedValue({ data: [] } as never);
    perms.value = { isAdmin: false };
  });

  it("lets a Manager whose only direct reports are Line Managers start a meeting", async () => {
    mockDefaults();
    perms.value = { isAdmin: false, isTeamLeader: true, isItalianTL: true };
    vi.mocked(tlScorecardService.getTeamMembers).mockResolvedValue({ data: [] } as never);
    const options = vi
      .spyOn(meetingsService, "startOptions")
      .mockResolvedValue({ has_squad_members: true, final_months: [] });
    renderPage("/tl-scorecard?tab=meetings");
    expect(await screen.findByRole("button", { name: "Start meeting" })).toBeInTheDocument();
    // Squad meetings have their own tab.
    expect(
      screen.getByText("What is due, and every 1-on-1 and Manager meeting you held.")
    ).toBeInTheDocument();
    options.mockRestore();
    perms.value = { isAdmin: false };
  });

  it("a Manager who is also a Project Manager starts nothing and keeps the whole form", async () => {
    mockDefaults();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
    perms.value = {
      isAdmin: false,
      isTeamLeader: true,
      isItalianTL: true,
      isProjectManager: true,
    };
    vi.mocked(tlScorecardService.getTeamMembers).mockResolvedValue({ data: [REPORT] } as never);
    const { unmount } = renderPage("/tl-scorecard?tab=team");
    // The team is loaded, so the answer about the reports is known.
    expect(
      (await screen.findAllByRole("button", { name: "Log meeting with Ana Hoxha" })).length
    ).toBeGreaterThan(0);
    unmount();
    renderPage("/tl-scorecard?tab=meetings");
    fireEvent.click(await screen.findByRole("button", { name: "Log meeting" }));
    const form = await screen.findByRole("dialog", { name: "Log a meeting" });
    expect(form.querySelector("#meeting-type")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Start meeting" })).toBeNull();
    vi.mocked(tlScorecardService.getTeamMembers).mockResolvedValue({ data: [] } as never);
    perms.value = { isAdmin: false };
  });

  it("a logged meeting also moves the schedules and the team on", async () => {
    // The due dates come from the held meetings, so a cached schedule would still say "Overdue".
    mockDefaults();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
    // A Manager who is also a Project Manager logs every kind with the form.
    perms.value = {
      isAdmin: false,
      isTeamLeader: true,
      isItalianTL: true,
      isProjectManager: true,
    };
    vi.mocked(tlScorecardService.createMeeting).mockResolvedValue({} as never);
    vi.mocked(tlScorecardService.getTeamMembers).mockResolvedValue({ data: [REPORT] } as never);
    const refreshed = vi.spyOn(QueryClient.prototype, "invalidateQueries");
    renderPage("/tl-scorecard?tab=meetings");
    fireEvent.click(await screen.findByRole("button", { name: "Log meeting" }));
    const dialog = await screen.findByRole("dialog", { name: "Log a meeting" });
    fireEvent.click(await within(dialog).findByRole("option", { name: "Ana Hoxha" }));
    fireEvent.click(within(dialog).getByRole("button", { name: /^log meeting$/i }));
    await waitFor(() => expect(tlScorecardService.createMeeting).toHaveBeenCalled());
    await waitFor(() =>
      expect(refreshed.mock.calls.map(([filter]) => filter?.queryKey?.[1])).toEqual(
        expect.arrayContaining(["scorecard", "records", "meeting-plans", "team-members"])
      )
    );
    refreshed.mockRestore();
    vi.mocked(tlScorecardService.getTeamMembers).mockResolvedValue({ data: [] } as never);
    perms.value = { isAdmin: false };
  });

  it("has one filled button on the Meetings tab", async () => {
    mockDefaults();
    perms.value = { isAdmin: false, isTeamLeader: true, isAlbanianTL: true };
    renderPage("/tl-scorecard?tab=meetings");
    expect(await screen.findByRole("button", { name: "Start meeting" })).toHaveClass("bg-primary");
    expect(screen.getByRole("link", { name: /visualize/i })).not.toHaveClass("bg-primary");
    perms.value = { isAdmin: false };
  });

  it("opens the create dialog from the records toolbar", async () => {
    mockDefaults();
    (tlScorecardService.listIdleFlags as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    renderPage("/tl-scorecard?tab=records&kind=idle");

    fireEvent.click(await screen.findByRole("button", { name: "Flag idle" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("starts non-current year data from scratch at January (01-01)", async () => {
    mockDefaults();
    renderPage("/tl-scorecard?year=2027");

    await waitFor(() => {
      expect(tlScorecardService.getScorecard).toHaveBeenCalledWith("2027-01-01");
    });
  });

  it("shows dashes, not 0% or a pace gap, for the meeting cards of a month that has not started", async () => {
    mockDefaults();
    (tlScorecardService.getScorecard as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: {
        ...SCORECARD,
        month: "2099-01-01",
        meetings: { ...SCORECARD.meetings, one_on_one_compliance_pct: 0, tl_sync_count: 0 },
        tl_sync_ytd: 0,
        tl_sync_expected_ytd: 4,
      },
    });

    renderPage("/tl-scorecard?year=2099");

    expect((await screen.findAllByText("Month has not started")).length).toBe(2);
    expect(screen.queryByText(/needed by now/)).not.toBeInTheDocument();
    expect(screen.queryByText(/of 4 met/)).not.toBeInTheDocument();
  });

  it("renders em-dash instead of n/a when metrics have no decisions or data", async () => {
    mockDefaults();
    (tlScorecardService.getScorecard as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: {
        ...SCORECARD,
        leave: {
          decided_count: 0,
          within_2_days: null,
          pct_within_2_days: null,
          pending_at_month_end: 0,
        },
        overtime: { decided_count: 0, avg_turnaround_days: null },
        meetings: {
          ...SCORECARD.meetings,
          one_on_one_compliance_pct: null,
          one_on_one_compliant: 0,
          one_on_one_eligible: 0,
        },
        promotion: { ...SCORECARD.promotion, promoted_pct: null },
      },
    });

    renderPage();

    await waitFor(() => {
      expect(screen.getAllByText("No decisions yet this month")).toHaveLength(2);
    });
    expect(screen.queryByText("n/a")).not.toBeInTheDocument();
    const dashes = screen.getAllByText("—");
    expect(dashes.length).toBeGreaterThanOrEqual(4);
  });

  it("renders renderProgression as a standalone sibling outside the overview band", async () => {
    mockDefaults();
    perms.value = { isAdmin: false, isTeamLeader: true };
    renderPage("/tl-scorecard", {
      renderProgression: ({ year }) => (
        <section data-testid="standalone-progression">Progression {year}</section>
      ),
    });

    const progression = await screen.findByTestId("standalone-progression");
    // The dead seniority-mix card is gone (it read a column with no writer), so
    // progression must sit outside the Approvals & Engagement band itself.
    expect(screen.queryByTestId("seniority-mix-card")).not.toBeInTheDocument();
    expect(
      screen.getByText("Approvals & Engagement").closest("section")?.contains(progression)
    ).toBe(false);
    perms.value = { isAdmin: false };
  });

  it("does not invoke progression for staff who do not lead a team", async () => {
    mockDefaults();
    perms.value = { isAdmin: true, isTeamLeader: false };
    const renderProgression = vi.fn(() => null);
    try {
      renderPage("/tl-scorecard", { renderProgression });

      expect(await screen.findByText("Approvals & Engagement")).toBeInTheDocument();
      expect(renderProgression).not.toHaveBeenCalled();
    } finally {
      perms.value = { isAdmin: false };
    }
  });

  it("hands the selected and current month to the readiness panel", async () => {
    mockDefaults();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/tl-scorecard?year=2025&month=2025-03"]}>
          <TLScorecardPage
            renderSkillsReadiness={({ selectedMonth, currentBusinessMonth }) => (
              <p>
                readiness {selectedMonth} {currentBusinessMonth.length}
              </p>
            )}
          />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(await screen.findByText("readiness 2025-03-01 7")).toBeInTheDocument();
  });
});

import React from "react";
import { AxiosHeaders } from "axios";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, it, expect, vi } from "vitest";
import { TLScorecardPage } from "./TLScorecardPage";
import { MainContentTransition } from "@/components/layout/MainContentTransition";
import { currentBusinessMonthKey, currentBusinessYear } from "@/lib/date-format-utils";
import { formatMonthLabel } from "@/lib/monthOptions";
import { tlScorecardService } from "../services/tlScorecardService";
import { downloadBlobResponse } from "@/lib/download";
import type { Scorecard } from "../types/tlScorecard";

vi.mock("../services/tlScorecardService", () => ({
  tlScorecardService: {
    getScorecard: vi.fn(),
    getTrend: vi.fn(),
    getEprProgress: vi.fn(),
    getApprovalEngagementScore: vi.fn(),
    getEngagementSurveyTeamAverage: vi.fn(),
    getEngagementSurveyTeamYearAverage: vi.fn(),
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

const mockDefaults = () => {
  (tlScorecardService.getScorecard as ReturnType<typeof vi.fn>).mockResolvedValue({
    data: SCORECARD,
  });
  (tlScorecardService.getEngagementSurveyTeamAverage as ReturnType<typeof vi.fn>).mockResolvedValue(
    {
      data: { period: "2026-09", average_score: null, response_count: 0 },
    }
  );
  vi.mocked(tlScorecardService.getEngagementSurveyTeamYearAverage).mockResolvedValue({
    data: { year: 2025, state: "empty", average_score: null, response_count: 0 },
  } as Awaited<ReturnType<typeof tlScorecardService.getEngagementSurveyTeamYearAverage>>);
  (tlScorecardService.getApprovalEngagementScore as ReturnType<typeof vi.fn>).mockResolvedValue({
    data: { engagement_score: 82 },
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

const LocationProbe = () => {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <output aria-label="Current route">
        {pathname}
        {search}
      </output>
      <button onClick={() => navigate(-1)}>Browser Back</button>
    </>
  );
};

const RoutedWorkspace = () => {
  const { pathname, state } = useLocation();
  return (
    <MainContentTransition pathname={state?.backgroundPathname ?? pathname}>
      <Routes>
        <Route path="/tl-scorecard" element={<TLScorecardPage />} />
        <Route path="/tl-scorecard/visualize" element={<TLScorecardPage />} />
      </Routes>
    </MainContentTransition>
  );
};

const renderPage = (entry = "/tl-scorecard") => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <RoutedWorkspace />
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>
  );
};

describe("TLScorecardPage", () => {
  it("opens Visualize in context and restores focus on Escape and Back", async () => {
    mockDefaults();
    vi.mocked(tlScorecardService.getTrend).mockResolvedValue({
      data: [],
      status: 200,
      statusText: "OK",
      headers: {},
      config: { headers: new AxiosHeaders() },
    });
    renderPage("/tl-scorecard?tab=evidence&year=2025&month=2025-04-01");

    expect(screen.getByText(/Q2 (Active|\d{4})/)).toBeInTheDocument();
    const trigger = screen.getByRole("link", { name: "Visualize" });
    trigger.focus();
    fireEvent.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: "TL Scorecard Visualization" });
    await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement));
    fireEvent.keyDown(document.activeElement!, { key: "Tab" });
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    expect(screen.getByLabelText("Current route", { selector: "output" })).toHaveTextContent(
      "/tl-scorecard/visualize?tab=evidence&year=2025&month=2025-04-01"
    );
    await waitFor(() => expect(tlScorecardService.getTrend).toHaveBeenCalledWith(6, "2025-04-01"));
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(
      screen.getByRole("tab", { name: "Partnership log", selected: true })
    ).toBeInTheDocument();

    trigger.focus();
    fireEvent.click(trigger);
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByText("Browser Back"));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("renders leave SLA, pending count, and OT turnaround from the scorecard endpoint", async () => {
    mockDefaults();

    renderPage();

    await waitFor(() => expect(screen.getByText("66.7%")).toBeInTheDocument());
    expect(screen.getByText(/average 1\.5d/)).toBeInTheDocument();
    expect(screen.getByText(/4 team member/)).toBeInTheDocument();
  });

  describe("HBPR cadence banner on the overview", () => {
    const withBanner = (hbpr_cadence: Scorecard["hbpr_cadence"]) => {
      mockDefaults();
      (tlScorecardService.getScorecard as ReturnType<typeof vi.fn>).mockResolvedValue({
        data: { ...SCORECARD, hbpr_cadence },
      });
    };
    const BANNER = /set your hbpr meeting cadence/i;

    it("shows one banner when the cadence is missing and editable, without fetching the partnership", async () => {
      withBanner({ assignment_id: 11, cadence_missing: true, can_edit_cadence: true });

      renderPage();

      expect(await screen.findAllByText(BANNER)).toHaveLength(1);
      expect(tlScorecardService.getPartnership).not.toHaveBeenCalled();
    });

    it("opens the cadence dialog from the banner", async () => {
      withBanner({ assignment_id: 11, cadence_missing: true, can_edit_cadence: true });

      renderPage();
      fireEvent.click(await screen.findByRole("button", { name: /set cadence/i }));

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

    await waitFor(() => expect(screen.getAllByText("8.2/10").length).toBeGreaterThan(0));
    expect(screen.getByText("Approval engagement (automated)")).toBeInTheDocument();
    expect(screen.getByText(/on-time decisions \(40%\)/i)).toBeInTheDocument();
    expect(screen.getByText(/No responses for this period/i)).toBeInTheDocument();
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

    await waitFor(() => expect(screen.getByText("8.7/10")).toBeInTheDocument());
    expect(screen.getByText("3 responses")).toBeInTheDocument();
  });

  it("shows the 1-on-1 fraction, the YTD sync pace and the leave count behind the percentages", async () => {
    mockDefaults();

    renderPage();

    await waitFor(() => expect(screen.getByText("3 of 4 met · Target: 100%")).toBeInTheDocument());
    expect(screen.getByText("9 of 45 YTD · 12 needed by now")).toBeInTheDocument();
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

    const buttons = await screen.findAllByRole("button", { name: /Export Summary/ });
    fireEvent.pointerDown(buttons[0], { button: 0, ctrlKey: false });
    fireEvent.click(
      await screen.findByRole("menuitem", {
        name: "Excel — " + formatMonthLabel(currentBusinessMonthKey()),
      })
    );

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

    fireEvent.pointerDown((await screen.findAllByRole("button", { name: /Export Summary/ }))[0], {
      button: 0,
      ctrlKey: false,
    });
    fireEvent.click(
      await screen.findByRole("menuitem", {
        name: "Excel — " + formatMonthLabel(currentBusinessMonthKey()),
      })
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(/could not be exported/i);
    expect(downloadBlobResponse).not.toHaveBeenCalled();
  });

  it("offers Overview, Records and Partnership log tabs and keeps Overview as the default", async () => {
    mockDefaults();
    renderPage();

    await waitFor(() => expect(screen.getByText("66.7%")).toBeInTheDocument());
    expect(screen.getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "Records" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Partnership log" })).toBeInTheDocument();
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

  it("shows the records description and current-quarter pill", async () => {
    mockDefaults();
    (tlScorecardService.listPIPRecords as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    renderPage("/tl-scorecard?tab=records&kind=pips");

    expect(await screen.findByText(/Historical activity log/i)).toBeInTheDocument();
    expect(screen.getByText(/Q[1-4] (Active|\d{4})/i)).toBeInTheDocument();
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

    expect(await screen.findByText("HBPR partnership")).toBeInTheDocument();
    expect(await screen.findByText("Elda Partner")).toBeInTheDocument();
    expect(screen.getByText("Mid-year EPR: not logged")).toBeInTheDocument();
    // The Line Manager authors the evidence.
    expect(screen.getByRole("button", { name: /log cadence meeting/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /change schedule/i })).toBeInTheDocument();
    perms.value = { isAdmin: false };
  });

  it("tells an unpaired Line Manager there is no HBPR yet", async () => {
    mockDefaults();
    renderPage("/tl-scorecard?tab=evidence");
    expect(await screen.findByText("No active HR business partner assignment")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /log cadence meeting/i })).not.toBeInTheDocument();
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
});

it("keeps the selected-year workbook visible when the optional history fails", async () => {
  mockDefaults();
  vi.mocked(tlScorecardService.listHbprEvidence).mockRejectedValueOnce(new Error("offline"));
  renderPage("/tl-scorecard?tab=evidence&year=2024");

  expect(await screen.findByText(/could not load the partnership log/i)).toBeInTheDocument();
  expect(screen.getByText(/no active hr business partner assignment/i)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Download 2024 workbook" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(screen.queryByText(/could not load the partnership log/i)).toBeNull());
  expect(tlScorecardService.listHbprEvidence).toHaveBeenCalledWith({ period_year: 2024 });
  fireEvent.click(screen.getByRole("button", { name: "Download 2024 workbook" }));
  expect(tlScorecardService.exportSummary).toHaveBeenCalledWith(
    "2024-01-01",
    undefined,
    "xlsx",
    "year"
  );
});

it("shows a suppressed historical year alongside the selected monthly pulse score", async () => {
  mockDefaults();
  const year = currentBusinessYear() - 1;
  vi.mocked(tlScorecardService.getEngagementSurveyTeamAverage).mockResolvedValue({
    data: { period: `${year}-04`, average_score: 8.1, response_count: 4 },
  } as Awaited<ReturnType<typeof tlScorecardService.getEngagementSurveyTeamAverage>>);
  vi.mocked(tlScorecardService.getEngagementSurveyTeamYearAverage).mockResolvedValue({
    data: { year, state: "suppressed", average_score: null, response_count: null },
  } as Awaited<ReturnType<typeof tlScorecardService.getEngagementSurveyTeamYearAverage>>);
  renderPage(`/tl-scorecard?year=${year}&month=${year}-04`);

  expect(await screen.findByText("8.1/10")).toBeInTheDocument();
  expect(screen.getByText(`Monthly pulse survey · April ${year}`)).toBeInTheDocument();
  expect(screen.getByText(`Annual pulse survey · ${year}`)).toBeInTheDocument();
  expect(
    await screen.findByText("Result withheld to protect respondent privacy")
  ).toBeInTheDocument();
  expect(tlScorecardService.getEngagementSurveyTeamYearAverage).toHaveBeenCalledWith(year);
});

import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";
import { createQueryClient } from "@/context/QueryContext";
import { sharedMinutes } from "@/components/meetings/testMinutes";
import type { SharedMinutes } from "@/types/meetingMinutes";
import { beforeEach, describe, it, expect, vi } from "vitest";
import { HbprWorkspacePage } from "./HbprWorkspacePage";
import { tlScorecardService } from "../services/tlScorecardService";
import type {
  Absence,
  HbprEvidence,
  HbprOverview,
  PromotionFlag,
  ReviewDelivery,
} from "../types/tlScorecard";

// The roster and the record explorer are shared DataTables; jsdom has no
// ResizeObserver. Assigned, not stubbed, so no `unstubAllGlobals` can remove it
// for a later DataTable test in the same worker.
if (!("ResizeObserver" in globalThis)) {
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

vi.mock("../services/tlScorecardService", () => ({
  tlScorecardService: {
    getHbprOverview: vi.fn(),
    listHbprEvidencePage: vi.fn(),
    getHbprRecordsPage: vi.fn(),
    getHbprRecordsSummary: vi.fn(),
    listSharedOneOnOnes: vi.fn(),
  },
}));

// The export button hits the workbook endpoint; assert the leader it is given.
vi.mock("../components/ExportButton", () => ({
  ExportButton: ({ leaderId, year }: { leaderId?: number; year?: number }) => (
    <span>
      <span>Export evidence for {leaderId ?? "none"}</span>
      <span>year {year}</span>
    </span>
  ),
}));

const svc = vi.mocked(tlScorecardService);
const YEAR = new Date().getFullYear();

const LEADER_A = {
  id: 7,
  name: "Alb TL",
  assignment_id: 11,
  cadence: "weekly" as const,
  cadence_missing: false,
  team_size: 4,
  last_meeting_on: `${YEAR}-03-01`,
  next_due_on: `${YEAR}-03-08`,
  cadence_status: "on_track" as const,
  epr_mid_year: false,
  epr_year_end: false,
  epr_stages: [],
  evidence_count: 2,
  last_evidence_on: `${YEAR}-03-01`,
};
const LEADER_B = {
  id: 8,
  name: "Second TL",
  assignment_id: 12,
  cadence: "monthly" as const,
  cadence_missing: false,
  team_size: 2,
  last_meeting_on: null,
  next_due_on: `${YEAR}-01-31`,
  cadence_status: "overdue" as const,
  epr_mid_year: true,
  epr_year_end: true,
  epr_stages: [],
  evidence_count: 1,
  last_evidence_on: `${YEAR}-01-05`,
};

const OVERVIEW: HbprOverview = {
  reporting_year: YEAR,
  recent_evidence_days: 7,
  needs_attention: {
    cadence_overdue: 1,
    cadence_due: 0,
    cadence_missing: 0,
    missing_mid_year_evidence: 1,
    missing_year_end_evidence: 1,
    recent_evidence: 1,
  },
  leaders: [LEADER_A, LEADER_B],
};

const EVIDENCE: HbprEvidence[] = [
  {
    id: 1,
    assignment: 11,
    albanian_tl: 7,
    albanian_tl_name: "Aldair Xhexhili",
    hbpr: 5,
    cadence: "weekly",
    kind: "cadence_meeting",
    kind_display: "Cadence meeting",
    status: "held",
    cancel_reason: "",
    occurred_on: `${YEAR}-03-01`,
    reporting_year: null,
    shared_summary: "Weekly governance sync.",
    action_items: "Follow up on attrition.",
    reference_url: "",
    recorded_by: 7,
    recorded_by_name: "Alb TL",
    updated_by: null,
    updated_by_name: null,
    next_due_on: null,
    cadence_status: "on_track",
    created_at: `${YEAR}-03-01T10:00:00Z`,
    updated_at: `${YEAR}-03-01T10:00:00Z`,
  },
  {
    id: 2,
    assignment: 12,
    albanian_tl: 8,
    albanian_tl_name: "Aldair Xhexhili",
    hbpr: 5,
    cadence: "monthly",
    kind: "epr_mid_year",
    kind_display: "EPR mid-year participation",
    status: "held",
    cancel_reason: "",
    occurred_on: `${YEAR}-06-15`,
    reporting_year: YEAR,
    shared_summary: "Mid-year participation.",
    action_items: "",
    reference_url: "",
    recorded_by: 8,
    recorded_by_name: "Second TL",
    updated_by: null,
    updated_by_name: null,
    next_due_on: null,
    cadence_status: "on_track",
    created_at: `${YEAR}-06-15T10:00:00Z`,
    updated_at: `${YEAR}-06-15T10:00:00Z`,
  },
  {
    id: 3,
    assignment: 11,
    albanian_tl: 7,
    albanian_tl_name: "Aldair Xhexhili",
    hbpr: 5,
    cadence: "weekly",
    kind: "cadence_meeting",
    kind_display: "Cadence meeting",
    status: "held",
    cancel_reason: "",
    occurred_on: `${YEAR - 1}-03-01`,
    reporting_year: null,
    shared_summary: "Last year's sync.",
    action_items: "",
    reference_url: "",
    recorded_by: 7,
    recorded_by_name: "Alb TL",
    updated_by: null,
    updated_by_name: null,
    next_due_on: null,
    cadence_status: "on_track",
    created_at: `${YEAR - 1}-03-01T10:00:00Z`,
    updated_at: `${YEAR - 1}-03-01T10:00:00Z`,
  },
];

const ABSENCE: Absence = {
  id: 21,
  employee: 2,
  employee_name: "Anna Rossi",
  flagged_by: 7,
  flagged_by_name: "Alb TL",
  absence_date: `${YEAR}-03-04`,
  reason: "Unjustified",
  addressed_on: null,
  notes: "",
};
const PROMOTION: PromotionFlag = {
  id: 22,
  employee: 3,
  employee_name: "Bruno Neri",
  nominated_by: 8,
  nominated_by_name: "Second TL",
  nominated_on: `${YEAR}-02-01`,
  status: "nominated",
  decided_on: null,
  decided_by: null,
  decision_note: "",
  notes: "",
};
const REVIEW: ReviewDelivery = {
  id: 23,
  leader: 7,
  leader_name: "Alb TL",
  period: `${YEAR}-03`,
  recipient: "Ops",
  delivered_on: `${YEAR}-03-20`,
  notes: "private review note",
};

const ok = <T,>(data: T) => ({ data }) as never;

const renderPage = (
  entry = "/hbpr",
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
) =>
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <HbprWorkspacePage />
      </MemoryRouter>
    </QueryClientProvider>
  );

// Radix tabs activate on mouseDown, not click.
const selectView = (name: string) => fireEvent.mouseDown(screen.getByRole("tab", { name }));

describe("HbprWorkspacePage", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    svc.getHbprOverview.mockResolvedValue(ok(OVERVIEW));
    // The API filters by reporting year and leader, so the mock does too.
    svc.listHbprEvidencePage.mockImplementation(async (params) => {
      const rows = EVIDENCE.slice(0, 2).filter(
        (e) => params.leader === undefined || e.albanian_tl === params.leader
      );
      return ok({ count: rows.length, results: rows });
    });
    svc.getHbprRecordsPage.mockImplementation(async ({ kind, status }) => {
      const byKind: Record<string, unknown[]> = {
        absences: [ABSENCE],
        promotions: [PROMOTION],
        reviews: [REVIEW],
      };
      const results = status ? [] : (byKind[kind] ?? []);
      return ok({ count: results.length, results });
    });
    svc.getHbprRecordsSummary.mockResolvedValue(ok({}));
  });

  it("shows the attention summary and the assigned leaders roster on the overview", async () => {
    renderPage();
    expect(await screen.findByText("Cadence meetings overdue")).toBeInTheDocument();
    expect(screen.getByText("Mid-year EPR not logged")).toBeInTheDocument();
    // The roster is one shared table (phone cards below md), so each name appears once.
    expect(screen.getAllByText("Alb TL").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Second TL").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Overdue").length).toBeGreaterThan(0);
  });

  it("names the workspace status in the header pill", async () => {
    renderPage();
    expect(await screen.findByRole("status", { name: "1 overdue" })).toBeInTheDocument();
  });

  it("shows Cadence on track in the header when nothing is due or overdue", async () => {
    svc.getHbprOverview.mockResolvedValue(
      ok({
        ...OVERVIEW,
        needs_attention: { ...OVERVIEW.needs_attention, cadence_overdue: 0, cadence_due: 0 },
      })
    );
    renderPage();
    expect(await screen.findByRole("status", { name: "Cadence on track" })).toBeInTheDocument();
  });

  it("shows Cadence not set read-only and counts it in the attention summary", async () => {
    svc.getHbprOverview.mockResolvedValue(
      ok({
        ...OVERVIEW,
        needs_attention: {
          ...OVERVIEW.needs_attention,
          cadence_overdue: 0,
          cadence_due: 0,
          cadence_missing: 1,
        },
        leaders: [
          {
            ...LEADER_A,
            cadence: null,
            cadence_display: "Not set",
            cadence_missing: true,
            next_due_on: null,
            cadence_status: "cadence_not_set" as const,
          },
        ],
      })
    );
    renderPage();
    expect((await screen.findAllByText("Cadence not set")).length).toBeGreaterThan(0);
    expect(screen.getByRole("status", { name: "1 cadence not set" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /set cadence|set schedule/i })).toBeNull();
  });

  it("shows the roster count in the table card header", async () => {
    renderPage();
    expect(await screen.findByText("2 Line Managers")).toBeInTheDocument();
  });

  it("shows leader avatars and keeps dates on one line", async () => {
    renderPage();
    await screen.findByText("Assigned Line Managers");
    // Avatar title + truncated name carry the same title.
    expect(screen.getAllByTitle("Alb TL").length).toBeGreaterThan(1);
    for (const cell of screen.getAllByText(/01\/03\/\d{4}|31\/01\/\d{4}/)) {
      expect(cell).toHaveClass("whitespace-nowrap");
    }
  });

  it("makes each attention tile itself the action", async () => {
    renderPage();
    expect(
      await screen.findByRole("link", { name: /cadence meetings overdue.*review 1 line manager/i })
    ).toHaveAttribute("href", expect.stringContaining("view=leaders"));
    expect(
      screen.getByRole("link", { name: /mid-year epr not logged.*open log/i })
    ).toHaveAttribute("href", expect.stringContaining("view=evidence"));
  });

  it("does not surface 1-on-1 or approval-decision alerts", async () => {
    renderPage();
    await screen.findByText("Cadence meetings overdue");
    // Only the tab for the shared ones.
    expect(screen.getAllByText(/1-on-1/i).map((element) => element.textContent)).toEqual([
      "Shared 1-on-1s",
    ]);
    expect(screen.queryByText(/awaiting approval/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/promotions to decide/i)).not.toBeInTheDocument();
  });

  it("shows an onboarding empty state when no team leaders are assigned", async () => {
    svc.getHbprOverview.mockResolvedValue(
      ok({
        ...OVERVIEW,
        leaders: [],
        needs_attention: { ...OVERVIEW.needs_attention, cadence_overdue: 0 },
      })
    );
    renderPage();
    expect(await screen.findByText("No Line Managers assigned yet")).toBeInTheDocument();
    expect(screen.queryByText("Needs your attention")).not.toBeInTheDocument();
  });

  it("points the selected tab at a panel that exists, in every view", async () => {
    renderPage();
    await screen.findByText("Needs your attention");
    for (const name of [
      "Overview",
      "Line Managers",
      "Records",
      "Shared 1-on-1s",
      "Partnership log",
    ]) {
      selectView(name);
      const tab = screen.getByRole("tab", { name });
      expect(tab).toHaveAttribute("aria-selected", "true");
      const panel = screen.getByRole("tabpanel", { name });
      expect(tab).toHaveAttribute("aria-controls", panel.id);
    }
  });

  it("shows no-access for a 403 instead of an empty workspace", async () => {
    svc.getHbprOverview.mockRejectedValue({ response: { status: 403 } });
    renderPage("/hbpr", createQueryClient());
    expect(await screen.findByText("You do not have access to this")).toBeInTheDocument();
    // A refusal is not an outage: nothing to retry and no error toast.
    expect(screen.queryByRole("button", { name: /retry|try again/i })).not.toBeInTheDocument();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("shows a retryable error for any other failure", async () => {
    svc.getHbprOverview.mockRejectedValueOnce(new Error("boom"));
    renderPage();
    expect(await screen.findByText("Could not load the workspace")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /retry/i })).toBeInTheDocument();
  });

  it("restores the active view from the URL and switches views via the tabs", async () => {
    renderPage(`/hbpr?view=evidence&year=${YEAR}`);
    expect(await screen.findByText(`Partnership log · ${YEAR}`)).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Partnership log" })).toHaveAttribute(
      "aria-selected",
      "true"
    );

    selectView("Records");
    expect(await screen.findByRole("heading", { name: /meetings records/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Records" })).toHaveAttribute("aria-selected", "true");
  });

  it("opens the complete published summary for the selected squad", async () => {
    const summary = "Review the handover and confirm the next milestone.".repeat(20);
    svc.getHbprRecordsPage.mockResolvedValue(
      ok({
        count: 1,
        results: [
          {
            id: 42,
            meeting_type: "team_meeting",
            team_name: "Platform Squad",
            organizer: 7,
            organizer_name: "Alb TL",
            occurred_on: `${YEAR}-03-01`,
            shared_summary: summary,
            notes: "Private fixture text",
          },
        ],
      })
    );
    renderPage("/hbpr?view=records&kind=meetings");
    const view = (await screen.findAllByRole("button", { name: /view platform squad/i }))[0];
    fireEvent.click(view);
    const dialog = await screen.findByRole("dialog", { name: "Platform Squad" });
    expect(within(dialog).getByText(summary)).toBeInTheDocument();
    expect(within(dialog).getByText(/squad meeting.*alb tl/i)).toBeInTheDocument();
    expect(within(dialog).queryByText("Private fixture text")).not.toBeInTheDocument();
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(view).toHaveFocus());
  });

  it("shows the latest focus with a history link that clears the period", async () => {
    renderPage(`/hbpr?view=records&kind=absences&year=${YEAR}`);
    expect(await screen.findByText(/Latest absence \(Anna Rossi\):/)).toBeInTheDocument();
    // The row detail renders in the shared table cell.
    expect((await screen.findAllByText("Unjustified")).length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: /view full absence history/i })).toHaveAttribute(
      "href",
      "/hbpr?view=records&kind=absences"
    );
  });

  it("shows which team leader authored each record", async () => {
    renderPage(`/hbpr?view=records&kind=absences&year=${YEAR}`);
    expect((await screen.findAllByText("Unjustified")).length).toBeGreaterThan(0);
    // The author cell carries the title; the export label does not.
    expect(screen.getAllByTitle("Alb TL").length).toBeGreaterThan(0);
  });

  it("shows member avatars and a pressed active kind", async () => {
    renderPage(`/hbpr?view=records&kind=absences&year=${YEAR}`);
    expect((await screen.findAllByText("Unjustified")).length).toBeGreaterThan(0);
    // Avatar title + truncated name carry the same title.
    expect(screen.getAllByTitle("Anna Rossi").length).toBeGreaterThan(1);
    const nav = screen.getByRole("navigation", { name: "Record types" });
    expect(within(nav).getByRole("button", { name: /absences/i })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
  });

  it("asks the API for the notification deep-link kind and shows its rows", async () => {
    renderPage("/hbpr?view=records&kind=absences");
    expect((await screen.findAllByText("Anna Rossi")).length).toBeGreaterThan(0);
    expect(screen.queryAllByText("Bruno Neri")).toHaveLength(0);
    expect(svc.getHbprRecordsPage).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "absences", limit: 25, offset: 0 })
    );
  });

  it("applies the promotion deep-link kind used by the notification links", async () => {
    renderPage("/hbpr?view=records&kind=promotions");
    expect((await screen.findAllByText("Bruno Neri")).length).toBeGreaterThan(0);
    expect(screen.queryAllByText("Anna Rossi")).toHaveLength(0);
  });

  it("defaults to the first record type when no kind is given", async () => {
    renderPage("/hbpr?view=records");
    await screen.findByRole("heading", { name: /meetings records/i });
    expect(svc.getHbprRecordsPage).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "meetings" })
    );
  });

  it("reports no matches for a filter combination that returns nothing", async () => {
    renderPage("/hbpr?view=records&kind=absences&status=addressed");
    expect((await screen.findAllByText("No records match these filters")).length).toBeGreaterThan(
      0
    );
  });

  it("sends status, period and leader to the API instead of filtering in the browser", async () => {
    renderPage("/hbpr?view=records&kind=pips&status=draft&period=2026-03&leader=8");
    await screen.findByRole("heading", { name: /improvement plans records/i });
    expect(svc.getHbprRecordsPage).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "pips",
        status: "draft",
        period: "2026-03",
        leader: 8,
      })
    );
  });

  it("passes the selected reporting year to the summary export", async () => {
    renderPage(`/hbpr?view=overview&year=${YEAR - 1}&leader=7`);
    expect(await screen.findByText(`year ${YEAR - 1}`)).toBeInTheDocument();
  });

  it("shows an unapproved legacy active PIP as pending", async () => {
    svc.getHbprRecordsPage.mockImplementation(async () =>
      ok({
        count: 1,
        results: [
          {
            id: 31,
            employee_name: "Legacy Employee",
            tl: 7,
            tl_name: "Alb TL",
            status: "active",
            approved_at: null,
            start_date: `${YEAR}-03-01`,
            status_note: "",
          },
        ],
      })
    );
    renderPage("/hbpr?view=records&kind=pips&status=draft");
    expect((await screen.findAllByText("Pending approval")).length).toBeGreaterThan(0);
    expect(screen.queryByText("Active")).not.toBeInTheDocument();
  });

  it("pages records on the server and restores the page from the URL", async () => {
    svc.getHbprRecordsPage.mockImplementation(async () => ok({ count: 60, results: [ABSENCE] }));
    renderPage("/hbpr?view=records&kind=absences");
    expect((await screen.findAllByText("Showing 1–25 of 60 records")).length).toBeGreaterThan(0);

    fireEvent.click(screen.getAllByRole("button", { name: "Next page" })[0]);
    await screen.findAllByText("Showing 26–50 of 60 records");
    expect(svc.getHbprRecordsPage).toHaveBeenLastCalledWith(
      expect.objectContaining({ offset: 25 })
    );
  });

  it("restores a deep-linked page", async () => {
    svc.getHbprRecordsPage.mockImplementation(async () => ok({ count: 60, results: [ABSENCE] }));
    renderPage("/hbpr?view=records&kind=absences&page=3");
    expect((await screen.findAllByText("Showing 51–60 of 60 records")).length).toBeGreaterThan(0);
    expect(svc.getHbprRecordsPage).toHaveBeenCalledWith(expect.objectContaining({ offset: 50 }));
  });

  it("scopes the evidence timeline to the reporting year on the server", async () => {
    renderPage(`/hbpr?view=evidence&year=${YEAR}`);
    expect(await screen.findByText("Weekly governance sync.")).toBeInTheDocument();
    expect(screen.getByText("Mid-year participation.")).toBeInTheDocument();
    expect(svc.listHbprEvidencePage).toHaveBeenCalledWith(
      expect.objectContaining({ period_year: YEAR, page: 1 })
    );
  });

  it("asks the API for one meeting type and returns to page one when it changes", async () => {
    renderPage(`/hbpr?view=evidence&year=${YEAR}&evidence_kind=epr_mid_year&page=2`);
    await screen.findByRole("button", { name: "Mid-year EPR", pressed: true });
    expect(svc.listHbprEvidencePage).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "epr_mid_year", page: 2 })
    );

    fireEvent.click(screen.getByRole("button", { name: "Cadence meetings" }));
    await waitFor(() =>
      expect(svc.listHbprEvidencePage).toHaveBeenCalledWith(
        expect.objectContaining({ kind: "cadence_meeting", page: 1 })
      )
    );
  });

  it("shows the recorder's avatar on the evidence timeline", async () => {
    renderPage(`/hbpr?view=evidence&year=${YEAR}`);
    await screen.findByText("Weekly governance sync.");
    expect(screen.getAllByTitle("Alb TL")).toHaveLength(1);
  });

  it("names the Line Manager on each evidence row", async () => {
    renderPage(`/hbpr?view=evidence&year=${YEAR}`);
    await screen.findByText("Weekly governance sync.");
    expect(screen.getAllByText("Aldair Xhexhili").length).toBeGreaterThan(0);
  });

  it("asks the API for the selected leader's evidence", async () => {
    renderPage(`/hbpr?view=evidence&year=${YEAR}&leader=8`);
    expect(await screen.findByText("Mid-year participation.")).toBeInTheDocument();
    expect(screen.queryByText("Weekly governance sync.")).not.toBeInTheDocument();
    expect(svc.listHbprEvidencePage).toHaveBeenCalledWith(expect.objectContaining({ leader: 8 }));
  });

  it("exports evidence for the selected leader", async () => {
    renderPage(`/hbpr?view=evidence&leader=8`);
    expect((await screen.findAllByText("Export evidence for 8")).length).toBeGreaterThan(0);
  });

  it("defaults the export to the first assigned leader", async () => {
    renderPage();
    expect(await screen.findByText("Export evidence for 7")).toBeInTheDocument();
  });

  it("ignores an out-of-scope leader deep link and falls back to the first leader", async () => {
    renderPage("/hbpr?view=evidence&leader=999");
    expect(await screen.findByText("Weekly governance sync.")).toBeInTheDocument();
    expect(screen.getByText("Mid-year participation.")).toBeInTheDocument();
    expect(screen.getAllByText("Export evidence for 7").length).toBeGreaterThan(0);
    expect(svc.listHbprEvidencePage).not.toHaveBeenCalledWith(
      expect.objectContaining({ leader: 999 })
    );
  });

  it("falls back to the current year for an out-of-range year", async () => {
    renderPage("/hbpr?view=evidence&year=1999");
    expect(await screen.findByText(`Partnership log · ${YEAR}`)).toBeInTheDocument();
  });

  it("never renders a review delivery's private notes", async () => {
    renderPage("/hbpr?view=records&kind=reviews");
    expect((await screen.findAllByText("Ops")).length).toBeGreaterThan(0);
    // The period is the visible substance; the TL's private note must not appear.
    expect(screen.getAllByText(`${YEAR}-03`).length).toBeGreaterThan(0);
    expect(screen.queryByText("private review note")).not.toBeInTheDocument();
  });

  it("renders record states as tone badges with icon and text, never color alone", async () => {
    renderPage("/hbpr?view=records&kind=absences");
    const badges = await screen.findAllByText(/working days open/i);
    expect(badges.length).toBeGreaterThan(0);
    for (const badge of badges) {
      expect(badge.closest('[role="status"]')).not.toBeNull();
    }
  });

  it("switches record kinds from the sidebar and drops the old status filter", async () => {
    renderPage("/hbpr?view=records&kind=absences&status=addressed");
    const nav = await screen.findByRole("navigation", { name: "Record types" });
    fireEvent.click(within(nav).getByRole("button", { name: /promotions/i }));
    await waitFor(() =>
      expect(svc.getHbprRecordsPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ kind: "promotions" })
      )
    );
    const last = svc.getHbprRecordsPage.mock.calls.at(-1)?.[0] as unknown as Record<
      string,
      unknown
    >;
    expect(last).not.toHaveProperty("status");
  });

  it("shows per-kind server counts in the sidebar", async () => {
    svc.getHbprRecordsSummary.mockResolvedValue(
      ok({
        meetings: 3,
        idle: 0,
        absences: 1,
        reviews: 0,
        pips: 0,
        promotions: 2,
      })
    );
    renderPage(`/hbpr?view=records&kind=absences&year=${YEAR}`);
    // Wait for both the page and the summary counts to land.
    expect((await screen.findAllByText("Anna Rossi")).length).toBeGreaterThan(0);
    const nav = await screen.findByRole("navigation", { name: "Record types" });
    await waitFor(() =>
      expect(within(nav).getByRole("button", { name: /meetings 3/i })).toBeInTheDocument()
    );
    expect(within(nav).getByRole("button", { name: /promotions 2/i })).toBeInTheDocument();
    expect(svc.getHbprRecordsSummary).toHaveBeenCalledWith({});
  });

  it("sends search text to the API instead of filtering in the browser", async () => {
    renderPage(`/hbpr?view=records&kind=absences&year=${YEAR}`);
    expect((await screen.findAllByText("Unjustified")).length).toBeGreaterThan(0);
    fireEvent.change(screen.getByRole("searchbox", { name: "Search records" }), {
      target: { value: "anna" },
    });
    await waitFor(() =>
      expect(svc.getHbprRecordsPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ q: "anna" })
      )
    );
  });

  it("renders the records CSV export in the toolbar", async () => {
    renderPage(`/hbpr?view=records&kind=absences&year=${YEAR}`);
    expect((await screen.findAllByText("Unjustified")).length).toBeGreaterThan(0);
    expect(
      screen.getByRole("button", { name: "Export matching records (CSV)" })
    ).toBeInTheDocument();
  });

  it("marks the active kind pressed and shows its server total", async () => {
    renderPage(`/hbpr?view=records&kind=absences&year=${YEAR}`);
    // Wait for the rows before asserting the count beside the kind.
    expect((await screen.findAllByText("Anna Rossi")).length).toBeGreaterThan(0);
    // The summary mock resolves no counts here, so only the active kind
    // falls back to its own page total.
    const nav = screen.getByRole("navigation", { name: "Record types" });
    const active = within(nav).getByRole("button", { name: /absences/i });
    expect(active).toHaveAttribute("aria-pressed", "true");
    expect(within(active).getByText("1")).toBeInTheDocument();
  });
});

describe("HbprWorkspacePage shared 1-on-1s", () => {
  const ROW = {
    id: 41,
    occurred_on: `${YEAR}-04-02`,
    line_manager_name: "Alb TL",
    employee_name: "Anna Rossi",
    summary: "Agreed a training plan.\nReview in June.",
    minutes: null as SharedMinutes | null,
  };
  const page = (results: unknown[], count = results.length) => ok({ count, results });

  beforeEach(() => {
    vi.resetAllMocks();
    svc.getHbprOverview.mockResolvedValue(ok(OVERVIEW));
    svc.listSharedOneOnOnes.mockResolvedValue(page([ROW]));
  });

  it("opens from the alert link and lists what was shared", async () => {
    renderPage("/hbpr?view=shared");
    expect(await screen.findByText("Anna Rossi")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Shared 1-on-1s" })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    const table = screen.getByRole("table");
    expect(within(table).getByRole("columnheader", { name: /line manager/i })).toBeInTheDocument();
    expect(within(table).getByText("Alb TL")).toBeInTheDocument();
    expect(within(table).getByText(`02/04/${YEAR}`)).toBeInTheDocument();
    expect(svc.listSharedOneOnOnes).toHaveBeenCalledWith(1);
  });

  it("shows the whole minutes in a detail dialog", async () => {
    renderPage("/hbpr?view=shared");
    fireEvent.click(await screen.findByRole("button", { name: /view 1-on-1 with Anna Rossi/i }));
    const dialog = screen.getByRole("dialog", { name: "1-on-1 with Anna Rossi" });
    expect(dialog).toHaveTextContent("Agreed a training plan.");
    expect(dialog).toHaveTextContent("Review in June.");
    expect(dialog).toHaveTextContent("Alb TL");
  });

  it("shows the parts of a 1-on-1 held on its own page, with a PDF", async () => {
    const minutes = sharedMinutes({ summary: [{ label: "Allocation", value: "IDLE risk" }] });
    svc.listSharedOneOnOnes.mockResolvedValue(page([{ ...ROW, minutes }]));
    renderPage("/hbpr?view=shared");
    fireEvent.click(await screen.findByRole("button", { name: /view 1-on-1 with Anna Rossi/i }));
    const dialog = screen.getByRole("dialog", { name: "1-on-1 with Anna Rossi" });
    expect(within(dialog).getByRole("heading", { name: "Workload & EPR" })).toBeInTheDocument();
    expect(dialog).toHaveTextContent("IDLE risk");
    expect(dialog).not.toHaveTextContent("Agreed a training plan.");
    expect(within(dialog).getByRole("button", { name: /PDF/ })).toBeEnabled();
  });

  it("says when a 1-on-1 appears while nothing is shared", async () => {
    svc.listSharedOneOnOnes.mockResolvedValue(page([]));
    renderPage("/hbpr?view=shared");
    expect(await screen.findByText("No shared 1-on-1s yet")).toBeInTheDocument();
    expect(
      screen.getByText("A 1-on-1 appears here when the Line Manager shares it with you.")
    ).toBeInTheDocument();
  });

  it("restores focus to the View button when the shared 1-on-1 dialog closes with Escape", async () => {
    renderPage("/hbpr?view=shared");
    const viewButton = await screen.findByRole("button", { name: /view 1-on-1 with Anna Rossi/i });
    viewButton.focus();
    fireEvent.click(viewButton);
    const dialog = await screen.findByRole("dialog", { name: "1-on-1 with Anna Rossi" });
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(viewButton).toHaveFocus();
  });

  it("offers a retry when the list fails", async () => {
    svc.listSharedOneOnOnes.mockRejectedValueOnce(new Error("boom"));
    renderPage("/hbpr?view=shared");
    fireEvent.click(await screen.findByRole("button", { name: /retry/i }));
    expect(await screen.findByText("Anna Rossi")).toBeInTheDocument();
  });

  it("pages through the server's list", async () => {
    svc.listSharedOneOnOnes.mockResolvedValue(page([ROW], 60));
    renderPage("/hbpr?view=shared");
    fireEvent.click(await screen.findByRole("button", { name: "Next page" }));
    await waitFor(() => expect(svc.listSharedOneOnOnes).toHaveBeenCalledWith(2));
  });

  it("goes back to the first page when stops emptied the open one", async () => {
    svc.listSharedOneOnOnes.mockImplementation(((requested: number) =>
      requested === 1
        ? Promise.resolve(page([ROW], 60))
        : Promise.reject({ response: { status: 404 } })) as never);
    renderPage("/hbpr?view=shared");
    fireEvent.click(await screen.findByRole("button", { name: "Next page" }));
    await waitFor(() => expect(svc.listSharedOneOnOnes).toHaveBeenCalledWith(2));
    expect(await screen.findByText("Anna Rossi")).toBeInTheDocument();
  });
});

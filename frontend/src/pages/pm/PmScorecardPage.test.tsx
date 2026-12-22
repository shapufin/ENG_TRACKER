import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { PmScorecardPage } from "./PmScorecardPage";
import {
  buildScorecardOverviewCsv,
  buildScorecardRecordsCsv,
  pmScorecardService,
  type PmGovernanceRecord,
  type PmScorecardOverview,
} from "@/services/pmScorecardService";
import { triggerCsvDownload } from "@/lib/pmLeaveUtils";
import { toast } from "sonner";
import { pmWorkspaceService } from "@/services/pmWorkspaceService";

vi.mock("@/services/pmWorkspaceService", () => ({
  pmWorkspaceService: { getLineManagers: vi.fn() },
}));

vi.mock("sonner", () => ({
  toast: {
    error: vi.fn(),
    warning: vi.fn(),
    success: vi.fn(),
  },
}));

vi.mock("@/services/pmScorecardService", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/pmScorecardService")>();
  return {
    ...actual,
    pmScorecardService: {
      getOverview: vi.fn(),
      getRecords: vi.fn(),
      getAllRecords: vi.fn(),
      getRecordDetail: vi.fn(),
    },
  };
});

vi.mock("@/lib/pmLeaveUtils", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/pmLeaveUtils")>();
  return {
    ...actual,
    triggerCsvDownload: vi.fn(),
  };
});

const overviewFixture: PmScorecardOverview = {
  business_today: "2026-12-21",
  pending_leave_count: 2,
  oldest_pending_days: 3,
  total_records: 5,
  signals: {
    pips_awaiting_approval: 1,
    unaddressed_absences: 2,
    idle_this_month: 3,
  },
  line_managers: [
    {
      id: 9,
      name: "Bledi Kola",
      team_name: "Alpha",
      team_size: 4,
      record_count: 5,
      open_idle_count: 1,
      unaddressed_absence_count: 2,
      active_pip_count: 1,
      awaiting_pip_count: 0,
    },
  ],
};

const restrictedRecord: PmGovernanceRecord = {
  id: "meeting-10",
  record_id: 10,
  kind: "meeting",
  is_one_on_one: true,
  subtype: "one_on_one",
  title: "1-on-1",
  recorded_date: "2026-12-18",
  status: "restricted",
  status_label: "1-on-1",
  person_id: 21,
  person_name: "Ana Member",
  is_person_employee: true,
  line_manager_ids: [9],
  line_manager_id: 9,
  line_manager_name: "Bledi Kola",
  team_name: "Alpha",
  decision_owner: null,
  shared_summary: null,
  metadata: {},
};

const pipRecord: PmGovernanceRecord = {
  id: "pip-2",
  record_id: 2,
  kind: "pip",
  is_one_on_one: false,
  subtype: null,
  title: "PIP — Ana Member",
  recorded_date: "2026-12-15",
  status: "awaiting_approval",
  status_label: "Awaiting approval",
  person_id: 21,
  person_name: "Ana Member",
  is_person_employee: true,
  line_manager_ids: [9],
  line_manager_id: 9,
  line_manager_name: "Bledi Kola",
  team_name: "Alpha",
  decision_owner: "Staff / HR",
  shared_summary: "Weekly goals aligned.",
  metadata: { closed_on: null },
};

const renderPage = () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/pm/scorecard"]}>
        <PmScorecardPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
};

describe("PmScorecardPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(pmWorkspaceService.getLineManagers).mockResolvedValue({
      business_today: "2026-12-21",
      results: [],
    });
    vi.mocked(pmScorecardService.getOverview).mockResolvedValue(overviewFixture);
    vi.mocked(pmScorecardService.getRecords).mockResolvedValue({
      count: 2,
      page: 1,
      page_size: 8,
      results: [restrictedRecord, pipRecord],
    });
    vi.mocked(pmScorecardService.getAllRecords).mockResolvedValue({
      rows: [restrictedRecord, pipRecord],
      totalCount: 2,
      truncated: false,
    });
    vi.mocked(pmScorecardService.getRecordDetail).mockResolvedValue(restrictedRecord);
  });

  it("does not export while the visible search is waiting to apply", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /PIPs awaiting decision/i }));
    const exportButton = await screen.findByRole("button", { name: /Export records CSV/i });
    fireEvent.change(screen.getByLabelText("Search governance records"), {
      target: { value: "narrow search" },
    });
    expect(exportButton).toBeDisabled();
  });

  it("shows real paired-manager approval queue signals", async () => {
    vi.mocked(pmWorkspaceService.getLineManagers).mockResolvedValue({
      business_today: "2026-12-21",
      results: [
        {
          id: 9,
          name: "Bledi Kola",
          sla_status: "breached",
          team_queue_count: 6,
          sla_threshold: 5,
        },
        {
          id: 10,
          name: "Manager B",
          sla_status: "near_sla",
          team_queue_count: 4,
          sla_threshold: 5,
          oldest_team_pending_days: 2,
        },
        { id: 11, name: "Manager C" },
      ],
    } as never);
    renderPage();
    expect(await screen.findByText(/1 above threshold/)).toBeInTheDocument();
    expect(screen.getByText(/6 pending · threshold 5/)).toBeInTheDocument();
    expect(screen.getByText(/threshold 5/)).toBeInTheDocument();
    expect(screen.getByText(/oldest pending 2d/)).toBeInTheDocument();
    expect(
      screen.getByText(/Queue status is unavailable for some Line Managers/)
    ).toBeInTheDocument();
  });

  it("distinguishes no paired managers from an all-clear", async () => {
    renderPage();
    expect(await screen.findByText("No paired Line Managers to assess.")).toBeInTheDocument();
  });

  it("shows near-threshold counts and healthy queue counts accurately", async () => {
    vi.mocked(pmWorkspaceService.getLineManagers).mockResolvedValue({
      business_today: "2026-12-21",
      results: [
        {
          id: 9,
          name: "Near Manager",
          sla_status: "near_sla",
          team_queue_count: 4,
          oldest_team_pending_days: 1,
        },
        {
          id: 10,
          name: "Healthy Manager",
          sla_status: "healthy",
          team_queue_count: 2,
          oldest_team_pending_days: 0,
        },
      ],
    } as never);
    renderPage();
    expect(
      await screen.findByText(/0 above threshold · 1 approaching · 1 within threshold/)
    ).toBeInTheDocument();
    expect(screen.getByText(/4 pending/)).toBeInTheDocument();
    expect(
      screen.queryByText(/All paired Line Manager queues are within threshold/)
    ).not.toBeInTheDocument();
  });

  it("states when every paired queue is within threshold", async () => {
    vi.mocked(pmWorkspaceService.getLineManagers).mockResolvedValue({
      business_today: "2026-12-21",
      results: [{ id: 9, name: "Healthy Manager", sla_status: "healthy", team_queue_count: 2 }],
    } as never);
    renderPage();
    expect(await screen.findByText(/1 within threshold/)).toBeInTheDocument();
    expect(
      screen.getByText("All paired Line Manager queues are within threshold.")
    ).toBeInTheDocument();
  });

  it("keeps loaded queue data visible when a refresh fails and retries", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const rows = {
      business_today: "2026-12-21",
      results: [
        {
          id: 9,
          name: "Bledi Kola",
          sla_status: "breached",
          team_queue_count: 6,
          sla_threshold: 5,
        },
      ],
    };
    vi.mocked(pmWorkspaceService.getLineManagers)
      .mockResolvedValueOnce(rows as never)
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(rows as never);
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/pm/scorecard"]}>
          <PmScorecardPage />
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(await screen.findByText(/1 above threshold/)).toBeInTheDocument();
    await client.invalidateQueries({ queryKey: ["pm", "workspace", "line-managers"] });
    expect(
      await screen.findByText(/Refresh failed; showing the last loaded queue status/)
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("region", { name: "Team approval queues" })).getByText(/6 pending/)
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(pmWorkspaceService.getLineManagers).toHaveBeenCalledTimes(3));
  });

  it("does not present a failed queue lookup as healthy", async () => {
    vi.mocked(pmWorkspaceService.getLineManagers).mockRejectedValue(new Error("unavailable"));
    renderPage();
    expect(await screen.findByText(/Queue status is unavailable/)).toBeInTheDocument();
    expect(screen.queryByText(/No Line Managers are over/)).not.toBeInTheDocument();
  });

  it("renders factual overview KPIs without fabricated SLA labels and exports overview CSV", async () => {
    renderPage();

    expect(await screen.findByText("Oldest waiting 3d")).toBeInTheDocument();
    expect(screen.getByText("Governance records")).toBeInTheDocument();
    expect(screen.queryByText("Shared governance records")).not.toBeInTheDocument();
    const signals = screen.getByRole("region", { name: "Needs attention" });
    expect(within(signals).getByText("PIPs awaiting decision")).toBeInTheDocument();
    expect(within(signals).getByText("Unaddressed absences")).toBeInTheDocument();
    expect(within(signals).getByText("Members flagged idle")).toBeInTheDocument();

    expect(screen.queryByText(/Breached/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/SLA %/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Export overview CSV \(1\)/i }));
    expect(triggerCsvDownload).toHaveBeenCalledTimes(1);
    expect(vi.mocked(triggerCsvDownload).mock.calls[0][1]).toContain("Bledi Kola");
  });

  it("routes Overview signal tile straight to Records tab with visible PIP filters", async () => {
    renderPage();

    await screen.findByText("PIPs awaiting decision");
    fireEvent.click(screen.getByRole("button", { name: /PIPs awaiting decision/i }));

    await waitFor(() =>
      expect(pmScorecardService.getRecords).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "pip",
          status: "awaiting_approval",
          page: 1,
          page_size: 8,
        })
      )
    );
    expect(
      await screen.findByText(/Active filters: Type: PIP · Status: Awaiting approval/i)
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Status filter")).toBeInTheDocument();
  });

  it("opens RecordDetailDrawer showing neutral restricted notice when shared_summary is null", async () => {
    renderPage();

    expect((await screen.findAllByText("Bledi Kola")).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "View records" }));

    const recordsSection = await screen.findByRole("region", { name: "Governance records" });
    const table = await within(recordsSection).findByRole("table");
    // Scoped to single LM simplifies column header to "Person".
    expect(within(table).getByRole("columnheader", { name: "Person" })).toBeInTheDocument();

    fireEvent.click(within(table).getByRole("button", { name: "View 1-on-1" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Summary restricted or unavailable")).toBeInTheDocument();
    await waitFor(() =>
      expect(pmScorecardService.getRecordDetail).toHaveBeenCalledWith("meeting", 10)
    );

    fireEvent.keyDown(dialog, { key: "Escape" });
  });

  it("shows explicit error state when overview fails", async () => {
    vi.mocked(pmScorecardService.getOverview).mockRejectedValueOnce(new Error("boom"));
    renderPage();

    expect(await screen.findByText("Could not load PM Scorecard")).toBeInTheDocument();
  });

  it("exports all matching records across pages via getAllRecords", async () => {
    vi.mocked(pmScorecardService.getRecords).mockResolvedValueOnce({
      count: 10,
      page: 1,
      page_size: 8,
      results: [restrictedRecord],
    });
    vi.mocked(pmScorecardService.getAllRecords).mockResolvedValueOnce({
      rows: [restrictedRecord, pipRecord],
      totalCount: 10,
      truncated: false,
    });
    renderPage();

    await screen.findByText("PIPs awaiting decision");
    fireEvent.click(screen.getByRole("button", { name: /PIPs awaiting decision/i }));
    const exportBtn = await screen.findByRole("button", { name: /Export records CSV \(10\)/i });
    fireEvent.click(exportBtn);

    await waitFor(() =>
      expect(pmScorecardService.getAllRecords).toHaveBeenCalledWith(
        expect.objectContaining({ type: "pip", status: "awaiting_approval" })
      )
    );
    await waitFor(() => expect(triggerCsvDownload).toHaveBeenCalledTimes(1));
    expect(vi.mocked(triggerCsvDownload).mock.calls[0][1]).toContain("PIP — Ana Member");
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it("warns when records CSV export is truncated at the page cap", async () => {
    vi.mocked(pmScorecardService.getRecords).mockResolvedValueOnce({
      count: 2500,
      page: 1,
      page_size: 8,
      results: [restrictedRecord],
    });
    vi.mocked(pmScorecardService.getAllRecords).mockResolvedValueOnce({
      rows: [restrictedRecord, pipRecord],
      totalCount: 2500,
      truncated: true,
    });
    renderPage();

    await screen.findByText("PIPs awaiting decision");
    fireEvent.click(screen.getByRole("button", { name: /PIPs awaiting decision/i }));
    const exportBtn = await screen.findByRole("button", {
      name: /Export first 2,000 of 2,500 records CSV/i,
    });
    fireEvent.click(exportBtn);

    await waitFor(() => expect(triggerCsvDownload).toHaveBeenCalledTimes(1));
    expect(toast.warning).toHaveBeenCalledWith(
      "Exported the first 2 of 2500 matching records. Narrow filters to export the rest."
    );
  });

  it("keeps selected Line Manager when Clear filters is clicked", async () => {
    renderPage();

    expect((await screen.findAllByText("Bledi Kola")).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "View records" }));
    await screen.findByText(/Scoped to/i);

    // Type a search filter while scoped to Bledi Kola, then clear filters.
    fireEvent.change(screen.getByLabelText("Search governance records"), {
      target: { value: "goals" },
    });
    expect(await screen.findByText(/Active filters: Search: "goals"/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(() =>
      expect(pmScorecardService.getRecords).toHaveBeenLastCalledWith(
        expect.objectContaining({ line_manager_id: 9, page: 1, page_size: 8 })
      )
    );
    expect(screen.getByText(/Scoped to/i)).toBeInTheDocument();
  });

  it("shows refresh error above existing details when detail fetch fails", async () => {
    vi.mocked(pmScorecardService.getRecordDetail).mockRejectedValueOnce(new Error("boom"));
    renderPage();

    expect((await screen.findAllByText("Bledi Kola")).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "View records" }));
    const recordsSection = await screen.findByRole("region", { name: "Governance records" });
    const table = await within(recordsSection).findByRole("table");
    fireEvent.click(within(table).getByRole("button", { name: "View 1-on-1" }));

    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("Could not refresh record details")).toBeInTheDocument();
    expect(within(dialog).getByText("Summary restricted or unavailable")).toBeInTheDocument();
  });

  it("neutralizes formula-injection prefixes in both scorecard CSV builders", () => {
    const ovCsv = buildScorecardOverviewCsv([
      { ...overviewFixture.line_managers[0], name: "=cmd|' /C calc'!A0" },
    ]);
    expect(ovCsv).toContain("'=cmd|' /C calc'!A0");

    const recCsv = buildScorecardRecordsCsv([
      { ...pipRecord, title: "@SUM(A1:A2)", shared_summary: "+1+1" },
    ]);
    expect(recCsv).toContain("'@SUM(A1:A2)");
    expect(recCsv).toContain("'+1+1");
  });

  it("includes subtype and summary visibility in governance exports", () => {
    const csv = buildScorecardRecordsCsv([
      { ...pipRecord, subtype: "follow_up" },
      restrictedRecord,
    ]);
    expect(csv).toContain("Subtype");
    expect(csv).toContain("Summary visibility");
    expect(csv).toContain("follow_up");
    expect(csv).toContain("Shared");
    expect(csv).toContain("Restricted or unavailable");
  });
});

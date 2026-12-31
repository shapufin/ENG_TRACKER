import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { PmScorecardPage } from "./PmScorecardPage";
import {
  buildScorecardOverviewCsv,
  buildScorecardRecordsCsv,
  pmScorecardService,
  type PmGovernanceRecord,
  type PmScorecardOverview,
} from "@/services/pmScorecardService";
import { triggerBlobDownload, triggerCsvDownload } from "@/lib/pmLeaveUtils";
import { toast } from "sonner";
import { pmWorkspaceService } from "@/services/pmWorkspaceService";
import { pmMetricsService } from "@/services/pmMetricsService";
import type { PmSlaResponse, PmTicketsResponse } from "@/services/pmMetricsService";

vi.mock("@/services/pmWorkspaceService", () => ({
  pmWorkspaceService: { getLineManagers: vi.fn(), getLineManagerTeam: vi.fn() },
}));

vi.mock("@/services/pmMetricsService", () => ({
  pmMetricsService: { getSla: vi.fn(), getTickets: vi.fn() },
}));

vi.mock("@/components/ui/select", async () => {
  const React = await import("react");
  const SelectContext = React.createContext<{
    value: string;
    onValueChange: (value: string) => void;
  } | null>(null);
  return {
    Select: ({
      children,
      value,
      onValueChange,
    }: {
      children: React.ReactNode;
      value: string;
      onValueChange: (value: string) => void;
    }) => (
      <SelectContext.Provider value={{ value, onValueChange }}>
        <select value={value} onChange={(event) => onValueChange(event.target.value)}>
          {children}
        </select>
      </SelectContext.Provider>
    ),
    SelectTrigger: ({
      children,
      "aria-label": ariaLabel,
    }: {
      children?: React.ReactNode;
      "aria-label"?: string;
    }) => <span aria-label={ariaLabel}>{children}</span>,
    SelectValue: () => null,
    SelectContent: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
    SelectItem: ({ value, children }: { value: string; children?: React.ReactNode }) => (
      <option value={value}>{children}</option>
    ),
  };
});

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
      exportRecords: vi.fn(),
    },
  };
});

vi.mock("@/lib/pmLeaveUtils", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/pmLeaveUtils")>();
  return {
    ...actual,
    triggerCsvDownload: vi.fn(),
    triggerBlobDownload: vi.fn(),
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
  status_label: "No shared content",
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

const slaTypeZero = { judged: 0, on_time: 0, on_time_pct: null, breaches: 0 };

const slaFixture: PmSlaResponse = {
  business_today: "2026-12-21",
  window_days: 30,
  line_managers: [
    {
      id: 9,
      on_time_pct: 88,
      breaches: 1,
      overdue_now: 0,
      waiting: 3,
      due_today: 0,
      oldest_waiting_days: 2,
      types: {
        leave: { judged: 5, on_time: 4, on_time_pct: 80, breaches: 0 },
        overtime: { judged: 2, on_time: 2, on_time_pct: 100, breaches: 0 },
        standby: slaTypeZero,
      },
    },
  ],
  own_decisions: {
    open: 2,
    oldest_waiting_days: 4,
    overdue_now: 1,
    decided: 9,
    on_time_pct: 88,
    breaches: 1,
    deadline_working_days: 3,
  },
  pending_leave_due: [],
};

const ticketsFixture: PmTicketsResponse = {
  business_today: "2026-12-21",
  from: "2026-11-22",
  to: "2026-12-21",
  line_managers: [
    {
      id: 9,
      resolved: 12,
      sla_breaches: 1,
      closed_without_sla: 2,
      employees_with_data: 3,
      team_size: 4,
    },
  ],
  employees: [],
};

const BrowserBack = () => {
  const navigate = useNavigate();
  return <button onClick={() => void navigate(-1)}>browser back</button>;
};

const renderPage = (entry = "/pm/scorecard") => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <PmScorecardPage />
        <BrowserBack />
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
    vi.mocked(pmMetricsService.getSla).mockResolvedValue(slaFixture);
    vi.mocked(pmMetricsService.getTickets).mockResolvedValue(ticketsFixture);
    vi.mocked(pmWorkspaceService.getLineManagerTeam).mockResolvedValue({
      line_manager_id: 9,
      business_today: "2026-12-21",
      results: [
        {
          id: 21,
          name: "Ana Member",
          team_name: "Alpha",
          seniority: null,
          techs: [],
          clients: [],
          on_leave_today: false,
          balance: null,
        },
      ],
    });
  });

  it("links each Line Manager's ticket total to their team's performance", async () => {
    renderPage();
    const links = await screen.findAllByRole("link", { name: "Team performance" });
    expect(links[0]).toHaveAttribute("href", "/ticket-kpi/team?line_manager_id=9");
  });

  it("leaves meetings to the Meetings page", async () => {
    renderPage("/pm/scorecard?tab=records&type=meeting");
    await waitFor(() => expect(pmScorecardService.getRecords).toHaveBeenCalled());
    expect(vi.mocked(pmScorecardService.getRecords).mock.lastCall?.[0]).toEqual(
      expect.objectContaining({ meetings: false })
    );
    expect(vi.mocked(pmScorecardService.getRecords).mock.lastCall?.[0]).not.toHaveProperty("type");
  });

  it("shows No shared content for an unshared Manager meeting and restores focus after closing the drawer", async () => {
    vi.mocked(pmScorecardService.getRecords).mockResolvedValue({
      count: 1,
      page: 1,
      page_size: 8,
      results: [
        {
          ...restrictedRecord,
          id: "meeting-12",
          record_id: 12,
          is_one_on_one: false,
          subtype: "tl_sync",
          title: "Manager meeting",
          status_label: "No shared content",
          shared_summary: null,
          pm_note: null,
        },
      ],
    });
    renderPage("/pm/scorecard?tab=records");
    const [viewButton] = await screen.findAllByRole("button", { name: "View Manager meeting" });
    const row = viewButton.closest("tr")!;
    expect(within(row).getByText("No shared content")).toBeInTheDocument();
    viewButton.focus();
    fireEvent.click(viewButton);
    const dialog = await screen.findByRole("dialog");
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(viewButton).toHaveFocus();
  });

  it("shows the server's status and a lock only where a summary can be withheld", async () => {
    const absence: PmGovernanceRecord = {
      ...restrictedRecord,
      id: "absence-3",
      record_id: 3,
      kind: "absence",
      is_one_on_one: false,
      subtype: null,
      title: "Unplanned absence",
      status: "unaddressed",
      status_label: "Unaddressed",
    };
    const promotion = { ...absence, id: "promotion-4", record_id: 4, kind: "promotion" as const };
    vi.mocked(pmScorecardService.getRecords).mockResolvedValue({
      count: 3,
      page: 1,
      page_size: 8,
      results: [{ ...restrictedRecord, status_label: "Status from server" }, absence, promotion],
    });
    renderPage("/pm/scorecard?tab=records");
    // Table and phone list are both in the DOM: one status and one lock (the meeting's) in each.
    expect(await screen.findAllByText("Status from server")).toHaveLength(2);
    expect(screen.getAllByRole("img", { name: "Summary restricted or unavailable" })).toHaveLength(
      2
    );
  });

  it("does not call a summary restricted for a kind that has none", () => {
    const absence = { ...restrictedRecord, kind: "absence" as const, is_one_on_one: false };
    expect(buildScorecardRecordsCsv([absence])).not.toMatch(/restricted/i);
  });

  it("hides previous governance actions during a record filter request", async () => {
    vi.mocked(pmScorecardService.getRecords).mockImplementation((params) =>
      params?.search
        ? new Promise(() => {})
        : Promise.resolve({ count: 1, page: 1, page_size: 8, results: [restrictedRecord] })
    );
    renderPage("/pm/scorecard?tab=records");
    const [view] = await screen.findAllByRole("button", { name: /^View /i });
    fireEvent.change(screen.getByLabelText("Search records"), {
      target: { value: "different records" },
    });
    await waitFor(() => expect(view).not.toBeInTheDocument());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("does not export while the visible search is waiting to apply", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /PIPs awaiting decision/i }));
    const exportButton = await screen.findByRole("button", { name: /Export records \(/i });
    fireEvent.change(screen.getByLabelText("Search records"), {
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

  it("does not offer the overview CSV once a refresh has failed", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/pm/scorecard"]}>
          <PmScorecardPage />
        </MemoryRouter>
      </QueryClientProvider>
    );
    const exportButton = await screen.findByRole("button", {
      name: /Export all Line Managers CSV \(1\)/i,
    });
    await waitFor(() => expect(exportButton).toBeEnabled());
    vi.mocked(pmScorecardService.getOverview).mockRejectedValue({ response: { status: 403 } });
    await client.refetchQueries();
    await screen.findByText("Could not load PM Scorecard");
    expect(screen.getByRole("button", { name: /Export all Line Managers CSV/i })).toBeDisabled();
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

  it("filters the table to Line Managers over the queue limit", async () => {
    vi.mocked(pmWorkspaceService.getLineManagers).mockResolvedValue({
      business_today: "2026-12-21",
      results: [{ id: 999, name: "Someone Else", sla_status: "breached", team_queue_count: 6 }],
    } as never);
    renderPage();
    const card = await screen.findByRole("button", { name: /over the queue limit/i });
    await waitFor(() => expect(card).toHaveTextContent("1"));
    expect(screen.getAllByRole("button", { name: /records for / }).length).toBeGreaterThan(0);
    fireEvent.click(card);
    expect(card).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("button", { name: /records for / })).not.toBeInTheDocument();
    expect(screen.getByText("No Line Manager is over the queue limit.")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /export filtered line managers csv \(0\)/i })
    ).toBeDisabled();
    fireEvent.click(card);
    expect(screen.getByRole("button", { name: /export all line managers csv/i })).toBeEnabled();
  });

  it("does not present a failed queue lookup as healthy", async () => {
    vi.mocked(pmWorkspaceService.getLineManagers).mockRejectedValue(new Error("unavailable"));
    renderPage();
    expect(await screen.findByText(/Queue status is unavailable/)).toBeInTheDocument();
    expect(screen.queryByText(/No Line Managers are over/)).not.toBeInTheDocument();
    const card = screen.getByRole("button", { name: /over the queue limit/i });
    expect(card).toHaveTextContent("—");
    expect(card).toBeDisabled();
  });

  it("renders factual overview KPIs without fabricated SLA labels and exports overview CSV", async () => {
    renderPage();

    expect(await screen.findByText("Oldest pending")).toBeInTheDocument();
    expect(screen.queryByText("Governance records")).not.toBeInTheDocument();
    expect(screen.queryByText("Shared governance records")).not.toBeInTheDocument();
    const signals = screen.getByRole("region", { name: "Needs attention" });
    expect(within(signals).getByText("PIPs awaiting decision")).toBeInTheDocument();
    expect(within(signals).getByText("Unaddressed absences")).toBeInTheDocument();
    expect(within(signals).getByText("Members flagged idle")).toBeInTheDocument();

    expect(screen.queryByText(/Breached/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/SLA %/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Export all Line Managers CSV \(1\)/i }));
    expect(triggerCsvDownload).toHaveBeenCalledTimes(1);
    expect(vi.mocked(triggerCsvDownload).mock.calls[0][1]).toContain("Bledi Kola");
  });

  it("routes Overview signal tile straight to the list with visible PIP filters", async () => {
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
    // A shared summary must not hide what the PIP is waiting for.
    expect((await screen.findAllByText("Awaiting approval")).length).toBeGreaterThan(0);
    expect(screen.queryByText("Shared")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Status filter")).toBeInTheDocument();
  });

  it("is one page of signals: no tabs and no record list", async () => {
    renderPage();
    expect((await screen.findAllByText("Bledi Kola")).length).toBeGreaterThan(0);
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(pmScorecardService.getRecords).not.toHaveBeenCalled();
  });

  it("opens a signal as a list named after it, with a way back", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /PIPs awaiting decision/i }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "PIPs · Awaiting approval" })
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: "Back to PM Scorecard" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "PM Scorecard" })
    ).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Records" })).not.toBeInTheDocument();
  });

  it("returns from a list to the signals on the browser's Back", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /PIPs awaiting decision/i }));
    await screen.findByRole("region", { name: "Records" });

    fireEvent.click(screen.getByRole("button", { name: "browser back" }));
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: "Records" })).not.toBeInTheDocument()
    );
  });

  it("names a Line Manager's unfiltered list", async () => {
    renderPage("/pm/scorecard?tab=records&manager=9");
    expect(
      await screen.findByRole("heading", { level: 1, name: "All records" })
    ).toBeInTheDocument();
  });

  it("opens RecordDetailDrawer showing neutral restricted notice when shared_summary is null", async () => {
    renderPage();

    expect((await screen.findAllByText("Bledi Kola")).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: /records for / }));

    const recordsSection = await screen.findByRole("region", { name: "Records" });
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

  it("sends meetings and their notes to Meetings", async () => {
    renderPage();
    expect((await screen.findAllByText("Bledi Kola")).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: /records for / }));

    const records = await screen.findByRole("region", { name: "Records" });
    expect(screen.queryByText(/shared notes/i)).not.toBeInTheDocument();
    expect(within(records).getByRole("link", { name: "Meetings" }).getAttribute("href")).toMatch(
      /^\/pm\/meetings\?manager=\d+$/
    );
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
    const exportBtn = await screen.findByRole("button", { name: /Export records \(10\)/i });
    fireEvent.pointerDown(exportBtn, { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByRole("menuitem", { name: /Export records CSV \(10\)/i }));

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
    const exportBtn = await screen.findByRole("button", { name: /Export records \(2500\)/i });
    fireEvent.pointerDown(exportBtn, { button: 0, ctrlKey: false });
    fireEvent.click(
      await screen.findByRole("menuitem", { name: /Export first 2,000 of 2,500 records CSV/i })
    );

    await waitFor(() => expect(triggerCsvDownload).toHaveBeenCalledTimes(1));
    expect(toast.warning).toHaveBeenCalledWith(
      "Exported the first 2 of 2500 matching records. Narrow filters to export the rest."
    );
  });

  it("exports the records workbook and shows the server's 400 message", async () => {
    const workbook = new Blob(["xlsx"]);
    vi.mocked(pmScorecardService.exportRecords).mockResolvedValue({
      blob: workbook,
      filename: "records-2026-12-21.xlsx",
    });
    renderPage();
    await screen.findByText("PIPs awaiting decision");
    fireEvent.click(screen.getByRole("button", { name: /PIPs awaiting decision/i }));
    fireEvent.pointerDown(await screen.findByRole("button", { name: /Export records \(2\)/i }), {
      button: 0,
      ctrlKey: false,
    });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Export records (.xlsx)" }));

    await waitFor(() =>
      expect(pmScorecardService.exportRecords).toHaveBeenCalledWith(
        expect.objectContaining({ type: "pip", status: "awaiting_approval" })
      )
    );
    expect(triggerBlobDownload).toHaveBeenCalledWith("records-2026-12-21.xlsx", workbook);

    vi.mocked(pmScorecardService.exportRecords).mockRejectedValue(
      new Error("More than 20,000 records match. Narrow the filters and export again.", {
        cause: new Error("400"),
      })
    );
    fireEvent.pointerDown(await screen.findByRole("button", { name: /Export records \(2\)/i }), {
      button: 0,
      ctrlKey: false,
    });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Export records (.xlsx)" }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "More than 20,000 records match. Narrow the filters and export again."
      )
    );
  });

  it("keeps selected Line Manager when Clear filters is clicked", async () => {
    renderPage();

    expect((await screen.findAllByText("Bledi Kola")).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: /records for / }));
    await screen.findByText(/Scoped to/i);

    // Type a search filter while scoped to Bledi Kola, then clear filters.
    fireEvent.change(screen.getByLabelText("Search records"), {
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
    fireEvent.click(screen.getByRole("button", { name: /records for / }));
    const recordsSection = await screen.findByRole("region", { name: "Records" });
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

  it("includes the PM note in governance exports", () => {
    const csv = buildScorecardRecordsCsv([{ ...pipRecord, pm_note: "Note for the PM" }]);
    expect(csv).toContain("Note for PM");
    expect(csv).toContain("Note for the PM");
  });

  const lmRow = (id: number, name: string, recordCount: number) => ({
    id,
    name,
    team_name: "Alpha",
    team_size: 3,
    record_count: recordCount,
    open_idle_count: 0,
    unaddressed_absence_count: 0,
    active_pip_count: 0,
    awaiting_pip_count: 0,
  });

  const slaRowFor = (
    id: number,
    overrides: Partial<PmSlaResponse["line_managers"][number]> = {}
  ): PmSlaResponse["line_managers"][number] => ({
    id,
    on_time_pct: null,
    breaches: 0,
    overdue_now: 0,
    waiting: 0,
    due_today: 0,
    oldest_waiting_days: null,
    types: { leave: slaTypeZero, overtime: slaTypeZero, standby: slaTypeZero },
    ...overrides,
  });

  it("shows the your-decisions strip and per-manager SLA and ticket metrics", async () => {
    vi.mocked(pmScorecardService.getOverview).mockResolvedValue({
      ...overviewFixture,
      line_managers: [lmRow(9, "Zed Manager", 5), lmRow(10, "Amy Manager", 3)],
    });
    vi.mocked(pmMetricsService.getSla).mockResolvedValue({
      ...slaFixture,
      line_managers: [
        slaRowFor(9, {
          on_time_pct: 88,
          breaches: 1,
          waiting: 3,
          oldest_waiting_days: 2,
          types: {
            leave: { judged: 5, on_time: 4, on_time_pct: 80, breaches: 0 },
            overtime: { judged: 2, on_time: 2, on_time_pct: 100, breaches: 0 },
            standby: slaTypeZero,
          },
        }),
        slaRowFor(10),
      ],
    });
    vi.mocked(pmMetricsService.getTickets).mockResolvedValue({
      ...ticketsFixture,
      line_managers: [
        {
          id: 9,
          resolved: 12,
          sla_breaches: 1,
          closed_without_sla: 2,
          employees_with_data: 3,
          team_size: 4,
        },
        {
          id: 10,
          resolved: null,
          sla_breaches: null,
          closed_without_sla: null,
          employees_with_data: 0,
          team_size: 4,
        },
      ],
    });
    renderPage();

    const strip = await screen.findByRole("region", { name: "Your decisions" });
    expect(await within(strip).findByText("Pending yours")).toBeInTheDocument();
    expect(within(strip).getByText("4d")).toBeInTheDocument();
    expect(within(strip).getByText("1 open now")).toBeInTheDocument();
    expect(within(strip).getByText("88% on time")).toBeInTheDocument();
    expect(
      within(strip).getByText(/Line Manager leave only · due within 3 working days/)
    ).toBeInTheDocument();

    const table = await screen.findByRole("table");
    // Default sort is most breaches first, so Zed Manager (1 breach) precedes Amy Manager.
    const rows = within(table).getAllByRole("row").slice(1);
    expect(within(rows[0]).getByRole("link", { name: /Manager$/ })).toHaveTextContent(
      "Zed Manager"
    );
    expect(within(rows[1]).getByRole("link", { name: /Manager$/ })).toHaveTextContent(
      "Amy Manager"
    );
    expect(within(table).getByText("Watch")).toBeInTheDocument();
    expect(within(table).getByText("Leave 80% · Overtime 100% · Standby —")).toBeInTheDocument();
    expect(within(table).getByText("oldest 2d")).toBeInTheDocument();
    expect(within(table).getByText("No decisions")).toBeInTheDocument();
    expect(within(table).getByText("No upload")).toBeInTheDocument();
    expect(within(table).getByText("· 1 breach")).toBeInTheDocument();
    // Three of four people uploaded: the total must not look complete.
    expect(within(table).getByText("3 of 4 people uploaded")).toBeInTheDocument();
  });

  it("sorts nullable metric columns with nulls last in both directions", async () => {
    vi.mocked(pmScorecardService.getOverview).mockResolvedValue({
      ...overviewFixture,
      line_managers: [
        lmRow(9, "Zed Manager", 5),
        lmRow(10, "Mid Manager", 3),
        lmRow(11, "Amy Manager", 4),
      ],
    });
    vi.mocked(pmMetricsService.getSla).mockResolvedValue({
      ...slaFixture,
      line_managers: [
        slaRowFor(9, { on_time_pct: 88, breaches: 0 }),
        slaRowFor(10),
        slaRowFor(11, { on_time_pct: 60, breaches: 0 }),
      ],
    });
    vi.mocked(pmMetricsService.getTickets).mockResolvedValue({
      ...ticketsFixture,
      line_managers: [
        {
          id: 9,
          resolved: 20,
          sla_breaches: 0,
          closed_without_sla: 2,
          employees_with_data: 3,
          team_size: 4,
        },
        {
          id: 10,
          resolved: null,
          sla_breaches: null,
          closed_without_sla: null,
          employees_with_data: 0,
          team_size: 4,
        },
        {
          id: 11,
          resolved: 5,
          sla_breaches: null,
          closed_without_sla: 5,
          employees_with_data: 2,
          team_size: 4,
        },
      ],
    });
    renderPage();

    const table = await screen.findByRole("table");
    const rowNames = () =>
      within(table)
        .getAllByRole("row")
        .slice(1)
        .map((row) => within(row).getByRole("link", { name: /Manager$/ }).textContent);

    expect(within(table).getByText("· SLA unknown")).toBeInTheDocument();
    const healthHeader = within(table).getByRole("columnheader", {
      name: /Decision health/,
    });
    fireEvent.click(within(healthHeader).getByRole("button"));
    expect(healthHeader).toHaveAttribute("aria-sort", "descending");
    expect(rowNames()).toEqual(["Zed Manager", "Amy Manager", "Mid Manager"]);

    fireEvent.click(within(healthHeader).getByRole("button"));
    expect(healthHeader).toHaveAttribute("aria-sort", "ascending");
    expect(rowNames()).toEqual(["Amy Manager", "Zed Manager", "Mid Manager"]);

    const ticketsHeader = within(table).getByRole("columnheader", {
      name: /Tickets 30d/,
    });
    fireEvent.click(within(ticketsHeader).getByRole("button"));
    expect(rowNames()).toEqual(["Zed Manager", "Amy Manager", "Mid Manager"]);
    fireEvent.click(within(ticketsHeader).getByRole("button"));
    expect(rowNames()).toEqual(["Amy Manager", "Zed Manager", "Mid Manager"]);
  });

  it("merges SLA, ticket and queue columns into the overview CSV in on-screen order", async () => {
    vi.mocked(pmScorecardService.getOverview).mockResolvedValue({
      ...overviewFixture,
      line_managers: [lmRow(9, "Zed Manager", 5), lmRow(10, "Amy Manager", 3)],
    });
    vi.mocked(pmWorkspaceService.getLineManagers).mockResolvedValue({
      business_today: "2026-12-21",
      results: [
        { id: 9, name: "Zed Manager", clients: ["Acme"], sla_status: "healthy" },
        { id: 10, name: "Amy Manager", clients: ["Beta", "Gamma"], sla_status: "near_sla" },
      ],
    } as never);
    vi.mocked(pmMetricsService.getSla).mockResolvedValue({
      ...slaFixture,
      line_managers: [
        slaRowFor(9, {
          on_time_pct: 88,
          breaches: 1,
          waiting: 3,
          oldest_waiting_days: 2,
          types: {
            leave: { judged: 5, on_time: 4, on_time_pct: 80, breaches: 0 },
            overtime: { judged: 2, on_time: 2, on_time_pct: 100, breaches: 0 },
            standby: slaTypeZero,
          },
        }),
        slaRowFor(10, {
          on_time_pct: 60,
          breaches: 5,
          waiting: 7,
          oldest_waiting_days: 5,
          types: {
            leave: { judged: 3, on_time: 2, on_time_pct: 60, breaches: 1 },
            overtime: slaTypeZero,
            standby: { judged: 2, on_time: 1, on_time_pct: 50, breaches: 1 },
          },
        }),
      ],
    });
    vi.mocked(pmMetricsService.getTickets).mockResolvedValue({
      ...ticketsFixture,
      line_managers: [
        {
          id: 9,
          resolved: 12,
          sla_breaches: 1,
          closed_without_sla: 2,
          employees_with_data: 3,
          team_size: 4,
        },
        {
          id: 10,
          resolved: null,
          sla_breaches: null,
          closed_without_sla: null,
          employees_with_data: 0,
          team_size: 4,
        },
      ],
    });
    renderPage();

    fireEvent.click(
      await screen.findByRole("button", { name: /Export all Line Managers CSV \(2\)/i })
    );
    const csv = vi.mocked(triggerCsvDownload).mock.calls[0][1];
    const lines = csv.split("\r\n");
    expect(lines[0]).toContain(
      "Clients,On time %,Leave on time %,Overtime on time %,Standby on time %,Waiting,Oldest waiting (days),Breaches (30d),Tickets closed (30d),Ticket SLA breaches (30d),Closed tickets without SLA info,People with ticket upload,SLA status,Queue"
    );
    // Default sort is most breaches first: Amy (5) before Zed (1).
    expect(lines[1]).toBe(
      "Amy Manager,Alpha,3,3,0,0,0,0,Beta; Gamma,60%,60%,No decisions,50%,7,5,5,No upload,No upload,No upload,0,Breached,Unavailable"
    );
    expect(lines[2]).toBe(
      "Zed Manager,Alpha,3,5,0,0,0,0,Acme,88%,80%,100%,No decisions,3,2,1,12,1,2,3,Breached,Unavailable"
    );
  });

  it("keeps the page working and isolates SLA failures to their cells", async () => {
    vi.mocked(pmMetricsService.getSla).mockRejectedValue(new Error("plugin disabled"));
    renderPage();

    const strip = await screen.findByRole("region", { name: "Your decisions" });
    expect(await within(strip).findByText("Unavailable")).toBeInTheDocument();

    const table = await screen.findByRole("table");
    await waitFor(() =>
      expect(within(table).getAllByText("Unavailable").length).toBeGreaterThanOrEqual(3)
    );
    // Tickets plugin still works.
    expect(within(table).getByText("2 without SLA info")).toBeInTheDocument();
    expect(within(table).getByText("· 1 breach")).toBeInTheDocument();
    expect(within(table).getByText("12")).toBeInTheDocument();

    const callsBefore = vi.mocked(pmMetricsService.getSla).mock.calls.length;
    fireEvent.click(within(strip).getByRole("button", { name: "Retry" }));
    await waitFor(() =>
      expect(vi.mocked(pmMetricsService.getSla).mock.calls.length).toBeGreaterThan(callsBefore)
    );
  });

  it("keeps the page working and isolates ticket failures to their cells", async () => {
    vi.mocked(pmMetricsService.getTickets).mockRejectedValue(new Error("plugin disabled"));
    renderPage();

    const table = await screen.findByRole("table");
    await waitFor(() => expect(within(table).getAllByText("Unavailable").length).toBe(1));
    expect(within(table).getByText("Watch")).toBeInTheDocument();
    expect(within(table).getByText("88%")).toBeInTheDocument();
    expect(within(table).queryByText("No upload")).not.toBeInTheDocument();
  });

  it("shows null-state copy for missing decisions and uploads", async () => {
    vi.mocked(pmMetricsService.getSla).mockResolvedValue({
      ...slaFixture,
      line_managers: [slaRowFor(9)],
      own_decisions: {
        open: 0,
        oldest_waiting_days: null,
        overdue_now: 0,
        decided: 0,
        on_time_pct: null,
        breaches: 0,
        deadline_working_days: 3,
      },
    });
    vi.mocked(pmMetricsService.getTickets).mockResolvedValue({
      ...ticketsFixture,
      line_managers: [
        {
          id: 9,
          resolved: null,
          sla_breaches: null,
          closed_without_sla: null,
          employees_with_data: 0,
          team_size: 4,
        },
      ],
    });
    renderPage();

    const strip = await screen.findByRole("region", { name: "Your decisions" });
    expect(await within(strip).findByText("No decisions yet")).toBeInTheDocument();

    const table = await screen.findByRole("table");
    expect(await within(table).findByText("No decisions")).toBeInTheDocument();
    expect(within(table).getByText("No upload")).toBeInTheDocument();
    expect(within(table).queryByText("Watch")).not.toBeInTheDocument();
  });

  it("Reset status clears only the status filter and keeps the other filters", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /records for / }));
    await screen.findByText(/Scoped to/i);

    const typeSelect = screen
      .getByLabelText("Record type filter")
      .closest("select") as HTMLSelectElement;
    fireEvent.change(typeSelect, { target: { value: "pip" } });

    const periodSelect = screen
      .getByLabelText("Period filter")
      .closest("select") as HTMLSelectElement;
    fireEvent.change(periodSelect, { target: { value: "last_30d" } });

    fireEvent.change(screen.getByLabelText("Search records"), {
      target: { value: "goals" },
    });
    await screen.findByText(/Active filters:.*Search: "goals"/i);

    const statusSelect = screen
      .getByLabelText("Status filter")
      .closest("select") as HTMLSelectElement;
    fireEvent.change(statusSelect, { target: { value: "awaiting_approval" } });
    await screen.findByText(/Status: Awaiting approval/i);

    fireEvent.click(screen.getByRole("button", { name: "Reset status" }));

    await waitFor(() => {
      const lastCall = vi.mocked(pmScorecardService.getRecords).mock.calls.at(-1)?.[0];
      expect(lastCall).toEqual(
        expect.objectContaining({
          line_manager_id: 9,
          type: "pip",
          search: "goals",
          page: 1,
          page_size: 8,
        })
      );
      expect(lastCall).not.toHaveProperty("status");
      expect(lastCall).toHaveProperty("from");
      expect(lastCall).toHaveProperty("to");
    });
    expect(screen.queryByRole("button", { name: "Reset status" })).not.toBeInTheDocument();
    expect(screen.getByText(/Scoped to/i)).toBeInTheDocument();
  });

  it("opens on the tab and manager named in the address (B3)", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/pm/scorecard?tab=records&manager=9"]}>
          <PmScorecardPage />
        </MemoryRouter>
      </QueryClientProvider>
    );
    await waitFor(() =>
      expect(pmScorecardService.getRecords).toHaveBeenCalledWith(
        expect.objectContaining({ line_manager_id: 9 })
      )
    );
  });

  it("hands its filters and page to the Line Manager link so Back can return (B4)", async () => {
    const Probe = () => <pre data-testid="state">{JSON.stringify(useLocation().state)}</pre>;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/pm/scorecard?sort=name&dir=asc"]}>
          <Routes>
            <Route path="/pm/scorecard" element={<PmScorecardPage />} />
            <Route path="/pm/line-managers/:id" element={<Probe />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );
    fireEvent.click((await screen.findAllByRole("link", { name: /Bledi Kola/ }))[0]);
    expect(await screen.findByTestId("state")).toHaveTextContent(
      JSON.stringify({ from: "scorecard", search: "?sort=name&dir=asc" })
    );
  });

  const renderAt = (url: string) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[url]}>
          <PmScorecardPage />
        </MemoryRouter>
      </QueryClientProvider>
    );
  };

  it("ignores address values it does not know", async () => {
    renderAt(
      "/pm/scorecard?tab=records&manager=abc&type=nope&status=x&period=never&from=soon&to=1&page=1.5&sort=zzz"
    );
    await waitFor(() => expect(pmScorecardService.getRecords).toHaveBeenCalled());
    expect(vi.mocked(pmScorecardService.getRecords).mock.calls[0][0]).toEqual({
      page: 1,
      page_size: 8,
      meetings: false,
    });
  });

  it("restores filters and page from the address when Back returns (B4)", async () => {
    vi.mocked(pmScorecardService.getRecords).mockResolvedValue({
      count: 20,
      page: 2,
      page_size: 8,
      results: [pipRecord],
    });
    renderAt(
      "/pm/scorecard?tab=records&manager=9&type=pip&status=awaiting_approval&period=custom&from=2026-01-01&to=2026-03-31&q=goals&page=2"
    );
    await waitFor(() => expect(pmScorecardService.getRecords).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(vi.mocked(pmScorecardService.getRecords).mock.calls.at(-1)?.[0]).toEqual({
      page: 2,
      page_size: 8,
      meetings: false,
      line_manager_id: 9,
      type: "pip",
      status: "awaiting_approval",
      from: "2026-01-01",
      to: "2026-03-31",
      search: "goals",
    });
    expect(screen.getByLabelText("Search records")).toHaveValue("goals");
  });
});

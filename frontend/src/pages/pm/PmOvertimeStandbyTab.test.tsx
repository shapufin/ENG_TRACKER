import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { triggerBlobDownload, triggerCsvDownload } from "@/lib/pmLeaveUtils";
import { pmMetricsService } from "@/services/pmMetricsService";
import {
  pmWorkspaceService,
  type PmLineManagerOvertimeStandbyResponse,
} from "@/services/pmWorkspaceService";
import { PmOvertimeStandbyTab } from "./PmOvertimeStandbyTab";

vi.mock("@/lib/pmLeaveUtils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pmLeaveUtils")>()),
  triggerBlobDownload: vi.fn(),
  triggerCsvDownload: vi.fn(),
}));
vi.mock("@/services/pmWorkspaceService", () => ({
  pmWorkspaceService: {
    getLineManagerOvertimeStandby: vi.fn(),
    downloadLineManagerOvertimeStandbyWorkbook: vi.fn(),
    getLineManagerTeam: vi.fn(),
  },
}));
vi.mock("@/services/pmMetricsService", () => ({
  pmMetricsService: { getOvertimeBands: vi.fn() },
}));

const zeroSummary = {
  overtime_hours: 0,
  approved_overtime_hours: 0,
  pending_overtime_hours: 0,
  overtime_count: 0,
  standby_hours: 0,
  approved_standby_hours: 0,
  pending_standby_hours: 0,
  standby_shifts: 0,
  carried_count: 0,
  pending_count: 0,
  approved_count: 0,
  rejected_count: 0,
};

const bandsOk = {
  line_manager_id: 3,
  month: "2026-12",
  available: true,
  reason: null,
  total: { day: 1.5, evening: 2, night: 0.5, weekend_holiday: 3, untimed: 0 },
  members: [],
};

/**
 * Echoes the requested month and reports the previous month (2026-11) as
 * `prevMonthStatus`, so the tab's latest-closed-month default resolves to
 * `initialMonthKey` (2026-12) unless a test says otherwise.
 */
function mockOvertimeStandby(data: object = {}, prevMonthStatus: "open" | "closed" = "open") {
  const overrides = data as Record<string, unknown>;
  vi.mocked(pmWorkspaceService.getLineManagerOvertimeStandby).mockImplementation(
    async (_lm, month) =>
      ({
        line_manager_id: 3,
        closed_at: null,
        closed_by_name: null,
        business_today: "2026-12-20",
        members: [],
        entries: [],
        ...overrides,
        month,
        period_status:
          month === "2026-11" ? prevMonthStatus : ((overrides.period_status as string) ?? "open"),
        summary: { ...zeroSummary, ...((overrides.summary as object) ?? {}) },
      }) as never
  );
}

beforeEach(() => {
  vi.mocked(pmMetricsService.getOvertimeBands).mockResolvedValue(bandsOk as never);
  vi.mocked(pmWorkspaceService.getLineManagerTeam).mockResolvedValue({
    line_manager_id: 3,
    business_today: "2026-12-20",
    results: [],
  });
});

/** The team exports share one menu; open it and return the wanted item. */
async function exportItem(name: string | RegExp) {
  const trigger = await screen.findByRole("button", { name: "Export team" });
  await waitFor(() => expect(trigger).toBeEnabled());
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
  return screen.findByRole("menuitem", { name });
}

describe("PmOvertimeStandbyTab export", () => {
  it("downloads the full scoped month workbook", async () => {
    const workbook = new Blob(["workbook"]);
    mockOvertimeStandby();
    vi.mocked(pmWorkspaceService.downloadLineManagerOvertimeStandbyWorkbook).mockResolvedValue({
      blob: workbook,
      filename: "pm-ot-standby-lm-3-2026-12-provisional.xlsx",
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <PmOvertimeStandbyTab managerId={3} managerName="Manager" initialMonthKey="2026-12" />
      </QueryClientProvider>
    );
    fireEvent.click(await exportItem("Export full month workbook (.xlsx)"));
    await waitFor(() =>
      expect(pmWorkspaceService.downloadLineManagerOvertimeStandbyWorkbook).toHaveBeenCalledWith(
        3,
        "2026-12"
      )
    );
    expect(vi.mocked(triggerBlobDownload)).toHaveBeenCalledWith(
      "pm-ot-standby-lm-3-2026-12-provisional.xlsx",
      workbook
    );
  });

  it("keeps month selection inside the API's supported years", async () => {
    mockOvertimeStandby();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <PmOvertimeStandbyTab managerId={3} managerName="Manager" initialMonthKey="2000-01" />
      </QueryClientProvider>
    );
    expect(screen.getByRole("button", { name: "Previous month" })).toBeDisabled();
    const picker = screen.getByLabelText("Select hours month");
    fireEvent.change(picker, { target: { value: "2100-12" } });
    expect(screen.getByRole("button", { name: "Next month" })).toBeDisabled();
    fireEvent.change(picker, { target: { value: "2101-01" } });
    await waitFor(() =>
      expect(pmWorkspaceService.getLineManagerOvertimeStandby).toHaveBeenCalledWith(3, "2100-12")
    );
    expect(pmWorkspaceService.getLineManagerOvertimeStandby).not.toHaveBeenCalledWith(3, "2101-01");
  });
  it("allows selecting a month directly and loads that period", async () => {
    mockOvertimeStandby();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <PmOvertimeStandbyTab managerId={3} managerName="Manager" initialMonthKey="2026-12" />
      </QueryClientProvider>
    );
    fireEvent.change(screen.getByLabelText("Select hours month"), {
      target: { value: "2025-04" },
    });
    await waitFor(() =>
      expect(pmWorkspaceService.getLineManagerOvertimeStandby).toHaveBeenCalledWith(3, "2025-04")
    );
  });
  it("exports all entries, or only non-rejected carried entries after filtering", async () => {
    const entry = {
      id: 1,
      category: "overtime",
      user_id: 1,
      user_name: "Employee",
      work_date: "2026-11-30",
      payroll_month: "2026-12",
      carried_over_from_month: "2026-11",
      hours: 2,
      start_time: null,
      end_time: null,
      status: "approved",
      clients: [],
      decided_at: null,
    };
    mockOvertimeStandby({
      summary: {
        overtime_hours: 2,
        approved_overtime_hours: 2,
        pending_overtime_hours: 0,
        overtime_count: 1,
        standby_hours: 0,
        approved_standby_hours: 0,
        pending_standby_hours: 0,
        standby_shifts: 0,
        carried_count: 1,
        pending_count: 0,
        period_status: "open" as const,
        approved_count: 1,
        rejected_count: 1,
      },
      entries: [
        entry,
        { ...entry, id: 2, user_name: "Rejected", status: "rejected" },
        { ...entry, id: 3, user_name: "Current", carried_over_from_month: null },
      ],
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <PmOvertimeStandbyTab managerId={3} managerName="经理" initialMonthKey="2026-12" />
      </QueryClientProvider>
    );
    fireEvent.click(await exportItem(/export all entries csv \(3\)/i));
    expect(vi.mocked(triggerCsvDownload).mock.calls[0][0]).toBe(
      "pm-ot-standby-manager-3-2026-12-provisional.csv"
    );
    expect(vi.mocked(triggerCsvDownload).mock.calls[0][1]).toContain("Rejected");
    fireEvent.click(screen.getByRole("button", { name: /carried from prior month/i }));
    fireEvent.click(await exportItem(/export carried entries csv \(1\)/i));
    const filteredCsv = vi.mocked(triggerCsvDownload).mock.calls[1][1];
    expect(filteredCsv).toContain("Employee");
    expect(filteredCsv).not.toContain("Rejected");
    expect(filteredCsv).not.toContain("Current");
  });
});

describe("PmOvertimeStandbyTab team breakdown", () => {
  const member = {
    user_id: 1,
    user_name: "Avery Example",
    team_name: "Support",
    seniority: "Senior",
    clients: ["North", "West"],
    overtime_hours: 5,
    approved_overtime_hours: 5,
    pending_overtime_hours: 0,
    overtime_count: 2,
    standby_hours: 4,
    approved_standby_hours: 4,
    pending_standby_hours: 0,
    standby_shifts: 1,
    carried_count: 1,
    pending_count: 0,
    period_status: "closed" as const,
  };
  const entry = {
    id: 1,
    category: "overtime",
    user_id: 1,
    user_name: "Avery Example",
    work_date: "2026-12-01",
    payroll_month: "2026-12",
    carried_over_from_month: null,
    hours: 2,
    start_time: null,
    end_time: null,
    status: "approved",
    clients: ["North"],
    decided_at: null,
  } as const;
  const data: PmLineManagerOvertimeStandbyResponse = {
    line_manager_id: 3,
    month: "2026-12",
    period_status: "closed",
    closed_at: null,
    closed_by_name: null,
    business_today: "2026-12-20",
    summary: {
      overtime_hours: 13,
      approved_overtime_hours: 13,
      pending_overtime_hours: 0,
      overtime_count: 3,
      standby_hours: 4,
      approved_standby_hours: 4,
      pending_standby_hours: 0,
      standby_shifts: 1,
      carried_count: 1,
      pending_count: 0,
      approved_count: 4,
      rejected_count: 1,
    },
    members: [
      member,
      {
        ...member,
        user_id: 2,
        user_name: "Blake Example",
        overtime_hours: 8,
        approved_overtime_hours: 8,
        pending_overtime_hours: 0,
        overtime_count: 1,
        standby_hours: 0,
        approved_standby_hours: 0,
        pending_standby_hours: 0,
        standby_shifts: 0,
        carried_count: 0,
      },
    ],
    entries: [
      { ...entry, clients: ["North"], carried_over_from_month: "2026-11" },
      { ...entry, id: 2, clients: ["West"], hours: 3 },
      { ...entry, id: 3, category: "standby", clients: ["North", "West"], hours: 4 },
      {
        ...entry,
        id: 4,
        clients: ["North"],
        hours: 7,
        status: "rejected",
        carried_over_from_month: "2026-11",
      },
      { ...entry, id: 5, user_id: 2, user_name: "Blake Example", clients: ["North"], hours: 8 },
    ],
  };

  function renderTab() {
    vi.mocked(triggerCsvDownload).mockClear();
    vi.mocked(triggerBlobDownload).mockClear();
    mockOvertimeStandby(data);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <PmOvertimeStandbyTab
          managerId={3}
          managerName="Example manager"
          initialMonthKey="2026-12"
        />
      </QueryClientProvider>
    );
  }

  it("shows pending hours apart from approved ones and marks an open month provisional", async () => {
    vi.mocked(triggerCsvDownload).mockClear();
    mockOvertimeStandby({
      ...data,
      period_status: "open",
      summary: { ...data.summary, approved_overtime_hours: 9, pending_overtime_hours: 4 },
      members: [{ ...member, approved_overtime_hours: 2, pending_overtime_hours: 3 }],
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <PmOvertimeStandbyTab managerId={3} managerName="Manager" initialMonthKey="2026-12" />
      </QueryClientProvider>
    );
    expect(await screen.findByText(/This month is provisional/)).toBeInTheDocument();
    expect(screen.getByText("9.0h")).toBeInTheDocument();
    expect(screen.getByText(/4\.0h pending/)).toBeInTheDocument();
    const row = screen.getByRole("row", { name: /avery example/i });
    expect(within(row).getByText("2.0h")).toBeInTheDocument();
    expect(within(row).getByText("+3.0h pending")).toBeInTheDocument();
    fireEvent.click(await exportItem(/team summary csv/i));
    expect(vi.mocked(triggerCsvDownload).mock.calls[0][0]).toMatch(/2026-12-provisional\.csv$/);
  });

  it("exports only the selected employee workbook from the ledger drawer", async () => {
    const workbook = new Blob(["employee workbook"]);
    // The server's file name is used as it is.
    const filename = "pm-ot-standby-employee-1-2026-12-provisional.xlsx";
    vi.mocked(pmWorkspaceService.downloadLineManagerOvertimeStandbyWorkbook).mockResolvedValue({
      blob: workbook,
      filename,
    });
    renderTab();
    const row = await screen.findByRole("row", { name: /avery example/i });
    fireEvent.click(within(row).getByRole("button", { name: "View Avery Example entries" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Export employee workbook (.xlsx)" })
    );
    await waitFor(() =>
      expect(pmWorkspaceService.downloadLineManagerOvertimeStandbyWorkbook).toHaveBeenCalledWith(
        3,
        "2026-12",
        1
      )
    );
    expect(triggerBlobDownload).toHaveBeenCalledWith(filename, workbook);
  });

  it("combines the category, client and search filters and exports the matching employee entries", async () => {
    HTMLElement.prototype.scrollIntoView = vi.fn();
    renderTab();
    const client = await screen.findByRole("combobox", {
      name: /filter overtime and standby by client/i,
    });
    fireEvent.keyDown(client, { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("option", { name: "North" }));
    fireEvent.click(
      within(screen.getByRole("group", { name: /filter by record category/i })).getByRole(
        "button",
        { name: "Overtime" }
      )
    );
    const search = screen.getByRole("searchbox", { name: /search overtime and standby/i });
    fireEvent.change(search, { target: { value: " aVeRy " } });

    const employeeRow = screen.getByRole("row", { name: /avery example/i });
    expect(within(employeeRow).getByText("2.0h")).toBeInTheDocument();
    expect(within(employeeRow).getByText("0.0h")).toBeInTheDocument();
    expect(screen.queryByRole("row", { name: /blake example/i })).not.toBeInTheDocument();
    const filtered = await exportItem(/export filtered entries csv \(2\)/i);
    expect(filtered).not.toHaveAttribute("aria-disabled");
    fireEvent.keyDown(filtered, { key: "Escape" });
    fireEvent.click(
      within(employeeRow).getByRole("button", { name: /export csv for avery example/i })
    );
    expect(triggerCsvDownload).toHaveBeenCalledWith(
      "pm-ot-standby-avery-example-1-2026-12.csv",
      expect.stringContaining("7.00")
    );
    const csv = vi.mocked(triggerCsvDownload).mock.calls[0][1];
    expect(csv).toContain("2.00");
    fireEvent.click(await exportItem("Export visible team summary CSV (1)"));
    expect(triggerCsvDownload).toHaveBeenLastCalledWith(
      "pm-ot-standby-team-summary-3-2026-12.csv",
      expect.stringContaining("Avery Example")
    );
    expect(csv).not.toContain("West");
    expect(csv).not.toContain("3.00");
    expect(csv).not.toContain("Blake Example");

    fireEvent.change(search, { target: { value: "no match" } });
    expect(screen.getByText("No entries match the current filters.")).toBeInTheDocument();
    const reset = screen.getByRole("button", { name: "Reset filters" });
    reset.focus();
    fireEvent.click(reset);
    expect(screen.getByRole("row", { name: /blake example/i })).toBeInTheDocument();
    expect(search).toHaveFocus();
  });

  it("counts the ledger categories by displayed entries and excludes rejected entries from Carried", async () => {
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "View Avery Example entries" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Avery Example" }));

    fireEvent.click(dialog.getByRole("button", { name: "Overtime (3)" }));
    expect(dialog.getAllByRole("listitem")).toHaveLength(3);
    expect(dialog.getByText("Rejected")).toBeInTheDocument();

    fireEvent.click(dialog.getByRole("button", { name: "Carried (1)" }));
    expect(dialog.getAllByRole("listitem")).toHaveLength(1);
    expect(dialog.queryByText("Rejected")).not.toBeInTheDocument();
  });

  it("restores focus to the employee's view button when closing the ledger", async () => {
    renderTab();
    const view = await screen.findByRole("button", { name: "View Avery Example entries" });
    view.focus();
    fireEvent.click(view);
    const dialog = await screen.findByRole("dialog", { name: "Avery Example" });
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(view).toHaveFocus());
  });

  it("starts each employee ledger with All entries selected", async () => {
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "View Avery Example entries" }));
    const firstDialog = await screen.findByRole("dialog", { name: "Avery Example" });
    fireEvent.click(within(firstDialog).getByRole("button", { name: "Standby (1)" }));
    fireEvent.keyDown(firstDialog, { key: "Escape" });

    fireEvent.click(await screen.findByRole("button", { name: "View Blake Example entries" }));
    const secondDialog = within(await screen.findByRole("dialog", { name: "Blake Example" }));
    expect(
      secondDialog.getByRole("button", { name: "All (1)", pressed: true })
    ).toBeInTheDocument();
    expect(secondDialog.getByRole("listitem")).toHaveTextContent("8.0h");
  });
});

describe("PmOvertimeStandbyTab latest closed month", () => {
  function renderTab() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <PmOvertimeStandbyTab managerId={3} managerName="Manager" initialMonthKey="2026-12" />
      </QueryClientProvider>
    );
  }

  it("stays on the previous month and says so when it is already closed", async () => {
    mockOvertimeStandby({ period_status: "closed" }, "closed");
    renderTab();
    expect(await screen.findByText("Showing the latest closed month")).toBeInTheDocument();
    expect(screen.getByLabelText("Select hours month")).toHaveValue("2026-11");
    await waitFor(() =>
      expect(pmMetricsService.getOvertimeBands).toHaveBeenCalledWith(3, "2026-11")
    );
  });

  it("falls back to the current month when the previous month is still open", async () => {
    mockOvertimeStandby();
    renderTab();
    await waitFor(() =>
      expect(pmWorkspaceService.getLineManagerOvertimeStandby).toHaveBeenCalledWith(3, "2026-12")
    );
    expect(await screen.findByLabelText("Select hours month")).toHaveValue("2026-12");
    expect(screen.queryByText("Showing the latest closed month")).not.toBeInTheDocument();
    expect(await screen.findByText(/This month is provisional/)).toBeInTheDocument();
  });

  it("never changes the month again after the user picks one", async () => {
    mockOvertimeStandby({ period_status: "closed" }, "closed");
    renderTab();
    const picker = await screen.findByLabelText("Select hours month");
    await waitFor(() => expect(picker).toHaveValue("2026-11"));
    fireEvent.change(picker, { target: { value: "2026-09" } });
    await waitFor(() =>
      expect(pmWorkspaceService.getLineManagerOvertimeStandby).toHaveBeenCalledWith(3, "2026-09")
    );
    expect(picker).toHaveValue("2026-09");
    expect(screen.queryByText("Showing the latest closed month")).not.toBeInTheDocument();
  });
});

describe("PmOvertimeStandbyTab approved overtime split", () => {
  const member = {
    user_id: 1,
    user_name: "Avery Example",
    team_name: "Support",
    seniority: "Senior",
    clients: [],
    overtime_hours: 5,
    approved_overtime_hours: 5,
    pending_overtime_hours: 0,
    overtime_count: 1,
    standby_hours: 0,
    approved_standby_hours: 0,
    pending_standby_hours: 0,
    standby_shifts: 0,
    carried_count: 0,
    pending_count: 0,
    period_status: "closed" as const,
  };
  const entry = {
    id: 1,
    category: "overtime",
    user_id: 1,
    user_name: "Avery Example",
    work_date: "2026-12-01",
    payroll_month: "2026-12",
    carried_over_from_month: null,
    hours: 2,
    start_time: "18:00",
    end_time: "20:00",
    status: "approved",
    clients: [],
    decided_at: null,
  } as const;

  function renderTab() {
    mockOvertimeStandby({
      period_status: "closed",
      members: [member],
      entries: [entry],
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <PmOvertimeStandbyTab managerId={3} managerName="Manager" initialMonthKey="2026-12" />
      </QueryClientProvider>
    );
  }

  it("shows the team band totals when bands are available", async () => {
    renderTab();
    expect(
      await screen.findByText(/Day 1\.5h · Evening 2\.0h · Night 0\.5h · Sunday\/holiday 3\.0h/)
    ).toBeInTheDocument();
    expect(pmMetricsService.getOvertimeBands).toHaveBeenCalledWith(3, "2026-12");
  });

  it("shows the backend reason when bands are unavailable", async () => {
    vi.mocked(pmMetricsService.getOvertimeBands).mockResolvedValue({
      ...bandsOk,
      available: false,
      reason: "Time bands need the payroll plugin migration.",
      total: null,
    } as never);
    renderTab();
    expect(
      await screen.findByText("Time bands need the payroll plugin migration.")
    ).toBeInTheDocument();
  });

  it("shows Split unavailable with retry when the bands request fails", async () => {
    vi.mocked(pmMetricsService.getOvertimeBands).mockRejectedValue(new Error("boom"));
    renderTab();
    expect(await screen.findByText("Split unavailable")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("shows the employee band split inside the drawer", async () => {
    vi.mocked(pmMetricsService.getOvertimeBands).mockResolvedValue({
      ...bandsOk,
      members: [{ user_id: 1, day: 2, evening: 0, night: 0, weekend_holiday: 0, untimed: 1 }],
    } as never);
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "View Avery Example entries" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Avery Example" }));
    expect(
      await dialog.findByText(/Day 2\.0h · Evening 0\.0h · Night 0\.0h · Sunday\/holiday 0\.0h/)
    ).toBeInTheDocument();
    expect(dialog.getByText(/No times recorded 1\.0h/)).toBeInTheDocument();
  });
});

describe("PmOvertimeStandbyDrawer exports", () => {
  const member = {
    user_id: 1,
    user_name: "Avery Example",
    team_name: "Support",
    seniority: "Senior",
    clients: [],
    overtime_hours: 2,
    approved_overtime_hours: 2,
    pending_overtime_hours: 0,
    overtime_count: 1,
    standby_hours: 0,
    approved_standby_hours: 0,
    pending_standby_hours: 0,
    standby_shifts: 0,
    carried_count: 0,
    pending_count: 0,
    period_status: "closed" as const,
  };
  const entry = {
    id: 1,
    category: "overtime",
    user_id: 1,
    user_name: "Avery Example",
    work_date: "2026-12-01",
    payroll_month: "2026-12",
    carried_over_from_month: null,
    hours: 2,
    start_time: null,
    end_time: null,
    status: "approved",
    clients: [],
    decided_at: null,
  } as const;

  function renderTab() {
    mockOvertimeStandby({ period_status: "closed", members: [member], entries: [entry] });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <PmOvertimeStandbyTab managerId={3} managerName="Manager" initialMonthKey="2026-12" />
      </QueryClientProvider>
    );
  }

  it("exports the entries shown by the drawer filter as employee CSV", async () => {
    vi.mocked(triggerCsvDownload).mockClear();
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "View Avery Example entries" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Avery Example" }));
    fireEvent.click(dialog.getByRole("button", { name: "Overtime (1)" }));
    fireEvent.click(dialog.getByRole("button", { name: "Export employee CSV" }));
    expect(triggerCsvDownload).toHaveBeenCalledWith(
      "pm-ot-standby-employee-1-2026-12.csv",
      expect.stringContaining("Avery Example")
    );
  });

  it("links to the full profile only when the member is in the loaded roster", async () => {
    vi.mocked(pmWorkspaceService.getLineManagerTeam).mockResolvedValue({
      line_manager_id: 3,
      business_today: "2026-12-20",
      results: [
        {
          id: 1,
          name: "Avery Example",
          team_name: "Support",
          seniority: "Senior",
          techs: [],
          clients: [],
          on_leave_today: false,
          balance: null,
        },
      ],
    });
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "View Avery Example entries" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Avery Example" }));
    expect(
      await dialog.findByRole("button", { name: "Open full profile Avery Example" })
    ).toBeInTheDocument();
  });

  it("omits the profile link when the member is not in the roster", async () => {
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "View Avery Example entries" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Avery Example" }));
    await dialog.findByRole("button", { name: "Export employee CSV" });
    await waitFor(() => expect(pmWorkspaceService.getLineManagerTeam).toHaveBeenCalledWith(3));
    expect(dialog.queryByRole("button", { name: /Open full profile/ })).not.toBeInTheDocument();
  });

  it("exports one employee's Excel workbook beside their CSV", async () => {
    const workbook = new Blob(["employee workbook"]);
    vi.mocked(pmWorkspaceService.downloadLineManagerOvertimeStandbyWorkbook).mockResolvedValue({
      blob: workbook,
      filename: "pm-ot-standby-employee-1-2026-12-provisional.xlsx",
    });
    renderTab();
    const row = await screen.findByRole("row", { name: /avery example/i });
    fireEvent.click(within(row).getByRole("button", { name: "Export Excel for Avery Example" }));
    await waitFor(() =>
      expect(pmWorkspaceService.downloadLineManagerOvertimeStandbyWorkbook).toHaveBeenCalledWith(
        3,
        "2026-12",
        1
      )
    );
    expect(triggerBlobDownload).toHaveBeenCalledWith(
      "pm-ot-standby-avery-example-1-2026-12-provisional.xlsx",
      workbook
    );
  });
});

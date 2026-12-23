import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});
import { act, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import TeamManagementPage from "./TeamManagementPage";
import { overtimeService } from "@/services/overtimeService";
import { standbyService } from "@/services/standbyService";
import { leaveService } from "@/services/leaveService";
import { userService } from "@/services/userService";

vi.mock("@/context/PermissionContext", () => ({
  usePermissions: () => ({ canManageTeam: true }),
}));

vi.mock("@/services/overtimeService", () => ({
  overtimeService: {
    getTeamLogs: vi.fn(),
    approve: vi.fn(),
    reject: vi.fn(),
    bulkApprove: vi.fn(),
    bulkReject: vi.fn(),
    bulkDelete: vi.fn(),
  },
}));

vi.mock("@/services/standbyService", () => ({
  standbyService: {
    getTeamLogs: vi.fn(),
    approve: vi.fn(),
    reject: vi.fn(),
    bulkApprove: vi.fn(),
    bulkReject: vi.fn(),
    bulkDelete: vi.fn(),
  },
}));

vi.mock("@/services/leaveService", () => ({
  leaveService: {
    getTeamLogs: vi.fn(),
    getTeamBalances: vi.fn(),
    approve: vi.fn(),
    reject: vi.fn(),
    bulkApprove: vi.fn(),
    bulkReject: vi.fn(),
  },
}));

vi.mock("@/services/userService", () => ({
  userService: { getMyTeamMembers: vi.fn() },
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const renderPage = () => {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <TeamManagementPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
};

describe("TeamManagementPage selection & bulk actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(overtimeService.getTeamLogs).mockResolvedValue({
      results: [
        {
          id: 101,
          user: 1,
          user_name: "alice",
          user_full_name: "Alice Smith",
          date: "2026-11-24",
          hours: 2,
          status: "pending",
          client_name: "Acme",
          ticket_references: ["ENG-1"],
          description: "Deploy",
          is_carried_over: false,
          created_at: "2026-11-24T10:00:00Z",
          updated_at: "2026-11-24T10:00:00Z",
        },
        {
          id: 102,
          user: 2,
          user_name: "bob",
          user_full_name: "Bob Jones",
          date: "2026-11-25",
          hours: 3,
          status: "pending",
          client_name: "Acme",
          ticket_references: ["ENG-2"],
          description: "Incident",
          is_carried_over: false,
          created_at: "2026-11-25T10:00:00Z",
          updated_at: "2026-11-25T10:00:00Z",
        },
      ],
      next: null,
      count: 2,
    } as any);
    vi.mocked(standbyService.getTeamLogs).mockResolvedValue({ results: [], next: null } as any);
    vi.mocked(leaveService.getTeamLogs).mockResolvedValue({ results: [], next: null } as any);
    vi.mocked(leaveService.getTeamBalances).mockResolvedValue([] as any);
    vi.mocked(userService.getMyTeamMembers).mockResolvedValue([
      { user: { id: 1, first_name: "Alice", last_name: "Smith" }, teams_detail: [] },
      { user: { id: 2, first_name: "Bob", last_name: "Jones" }, teams_detail: [] },
    ] as any);
    vi.mocked(overtimeService.bulkApprove).mockResolvedValue({
      approved_count: 1,
      failed_ids: [],
    } as any);
    vi.mocked(overtimeService.bulkReject).mockResolvedValue({
      rejected_count: 1,
      failed_ids: [],
    } as any);
  });

  it("shows bulk operations panel when a row is selected and sends typed reject reason", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText("Alice Smith")).toBeInTheDocument());

    const checkboxes = screen.getAllByRole("checkbox");
    expect(checkboxes.length).toBeGreaterThan(1);
    fireEvent.click(checkboxes[1]);

    await waitFor(() =>
      expect(screen.getByRole("button", { name: /^approve$/i })).toBeInTheDocument()
    );

    fireEvent.click(screen.getByRole("button", { name: /^reject$/i }));
    const reasonInput = await screen.findByLabelText(/rejection reason/i);
    fireEvent.change(reasonInput, { target: { value: "Missing ticket reference" } });
    fireEvent.click(screen.getByRole("button", { name: /^confirm$/i }));

    await waitFor(() =>
      expect(overtimeService.bulkReject).toHaveBeenCalledWith([102], "Missing ticket reference")
    );
  });

  it("bulk approves selected rows", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText("Alice Smith")).toBeInTheDocument());

    const checkboxes = screen.getAllByRole("checkbox");
    fireEvent.click(checkboxes[1]);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /^approve$/i })).toBeInTheDocument()
    );

    fireEvent.click(screen.getByRole("button", { name: /^approve$/i }));
    fireEvent.click(await screen.findByRole("button", { name: /^confirm$/i }));

    await waitFor(() => expect(overtimeService.bulkApprove).toHaveBeenCalledWith([102]));
  });

  it("bulk approves every pending overtime block represented by a grouped day row", async () => {
    const blocks = [201, 202].map((id, index) => ({
      id,
      user: 1,
      user_name: "alice",
      user_full_name: "Alice Smith",
      date: "2026-11-24",
      start_time: index === 0 ? "08:00" : "10:00",
      end_time: index === 0 ? "10:00" : "12:00",
      hours: 2,
      status: "pending",
      client_name: "Acme",
      ticket_references: [`ENG-${id}`],
      description: "Deploy",
      is_carried_over: false,
      created_at: "2026-11-24T10:00:00Z",
      updated_at: "2026-11-24T10:00:00Z",
    }));
    vi.mocked(overtimeService.getTeamLogs).mockResolvedValue({
      results: blocks,
      next: null,
      count: blocks.length,
    } as any);

    renderPage();

    await screen.findAllByText("Alice Smith");
    fireEvent.click(screen.getByRole("button", { name: "Approve 201" }));

    await waitFor(() => expect(overtimeService.bulkApprove).toHaveBeenCalledWith([201, 202]));
    expect(overtimeService.approve).not.toHaveBeenCalled();
  });

  it("uses single-record approval for an ungrouped overtime row", async () => {
    vi.mocked(overtimeService.getTeamLogs).mockResolvedValue({
      results: [
        {
          id: 201,
          user: 1,
          user_name: "alice",
          user_full_name: "Alice Smith",
          date: "2026-11-24",
          hours: 2,
          status: "pending",
          client_name: "Acme",
          ticket_references: ["ENG-201"],
          description: "Deploy",
          is_carried_over: false,
          created_at: "2026-11-24T10:00:00Z",
          updated_at: "2026-11-24T10:00:00Z",
        },
      ],
      next: null,
      count: 1,
    } as any);

    renderPage();

    await screen.findAllByText("Alice Smith");
    fireEvent.click(screen.getByRole("button", { name: "Approve 201" }));

    await waitFor(() => expect(overtimeService.approve).toHaveBeenCalledWith(201));
    expect(overtimeService.bulkApprove).not.toHaveBeenCalled();
  });

  it("bulk approves every segment represented by a multi-day standby rotation", async () => {
    const days = [
      { id: 301, date: "2026-11-24" },
      { id: 302, date: "2026-11-25" },
    ].map(({ id, date }) => ({
      id,
      user: 1,
      user_name: "alice",
      user_full_name: "Alice Smith",
      date,
      hours: 8,
      status: "pending",
      pattern: null,
      description: "Rotation",
      evidence: "",
      approved_by: null,
      approved_at: null,
      rejection_reason: "",
      created_at: `${date}T10:00:00Z`,
      updated_at: `${date}T10:00:00Z`,
    }));
    vi.mocked(standbyService.getTeamLogs).mockResolvedValue({
      results: days,
      next: null,
      count: days.length,
    } as any);
    vi.mocked(standbyService.bulkApprove).mockResolvedValue({
      approved_count: days.length,
      failed_ids: [],
    } as any);

    renderPage();
    fireEvent.mouseDown(screen.getByRole("tab", { name: /standby/i }));

    await screen.findAllByText("Rotation");
    fireEvent.click(screen.getByRole("button", { name: "Approve 301" }));

    await waitFor(() => expect(standbyService.bulkApprove).toHaveBeenCalledWith([301, 302]));
    expect(standbyService.approve).not.toHaveBeenCalled();
  });

  it("uses single-record approval for an ungrouped standby row", async () => {
    vi.mocked(standbyService.getTeamLogs).mockResolvedValue({
      results: [
        {
          id: 301,
          user: 1,
          user_name: "alice",
          user_full_name: "Alice Smith",
          date: "2026-11-24",
          hours: 8,
          status: "pending",
          pattern: null,
          description: "Rotation",
          evidence: "",
          approved_by: null,
          approved_at: null,
          rejection_reason: "",
          created_at: "2026-11-24T10:00:00Z",
          updated_at: "2026-11-24T10:00:00Z",
        },
      ],
      next: null,
      count: 1,
    } as any);

    renderPage();
    fireEvent.mouseDown(screen.getByRole("tab", { name: /standby/i }));

    await screen.findAllByText("Rotation");
    fireEvent.click(screen.getByRole("button", { name: "Approve 301" }));

    await waitFor(() => expect(standbyService.approve).toHaveBeenCalledWith(301));
    expect(standbyService.bulkApprove).not.toHaveBeenCalled();
  });

  it("renders the active tab when its data loads before other tab data", async () => {
    vi.mocked(standbyService.getTeamLogs).mockReturnValue(new Promise(() => {}) as any);
    vi.mocked(leaveService.getTeamLogs).mockReturnValue(new Promise(() => {}) as any);

    renderPage();

    expect(await screen.findByText("Alice Smith")).toBeInTheDocument();
    expect(screen.getByRole("table")).toBeInTheDocument();
  });

  it("clears selection when switching tabs or changing filters", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText("Alice Smith")).toBeInTheDocument());

    const checkboxes = screen.getAllByRole("checkbox");
    fireEvent.click(checkboxes[1]);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /^approve$/i })).toBeInTheDocument()
    );

    fireEvent.mouseDown(screen.getByRole("tab", { name: /standby/i }));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /^approve$/i })).not.toBeInTheDocument()
    );
  });

  it("clears selection when collapsing a monthly section", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText("Alice Smith")).toBeInTheDocument());

    const checkboxes = screen.getAllByRole("checkbox");
    fireEvent.click(checkboxes[1]);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /^approve$/i })).toBeInTheDocument()
    );

    const monthButton = screen.getByRole("button", { name: /november 2026/i });
    fireEvent.click(monthButton);
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /^approve$/i })).not.toBeInTheDocument()
    );
  });
});

describe("TeamManagementPage columns menu, empty state and footer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    vi.mocked(overtimeService.getTeamLogs).mockResolvedValue({
      results: [
        {
          id: 101,
          user: 1,
          user_name: "alice",
          user_full_name: "Alice Smith",
          date: "2026-11-24",
          hours: 2,
          status: "pending",
          client_name: "Acme",
          ticket_references: ["ENG-1"],
          description: "Deploy",
          is_carried_over: false,
          created_at: "2026-11-24T10:00:00Z",
          updated_at: "2026-11-24T10:00:00Z",
        },
        {
          id: 102,
          user: 2,
          user_name: "bob",
          user_full_name: "Bob Jones",
          date: "2026-11-25",
          hours: 3,
          status: "pending",
          client_name: "Acme",
          ticket_references: ["ENG-2"],
          description: "Incident",
          is_carried_over: false,
          created_at: "2026-11-25T10:00:00Z",
          updated_at: "2026-11-25T10:00:00Z",
        },
      ],
      next: null,
      count: 2,
    } as any);
    vi.mocked(standbyService.getTeamLogs).mockResolvedValue({ results: [], next: null } as any);
    vi.mocked(leaveService.getTeamLogs).mockResolvedValue({ results: [], next: null } as any);
    vi.mocked(leaveService.getTeamBalances).mockResolvedValue([] as any);
    vi.mocked(userService.getMyTeamMembers).mockResolvedValue([
      { user: { id: 1, first_name: "Alice", last_name: "Smith" }, teams_detail: [] },
      { user: { id: 2, first_name: "Bob", last_name: "Jones" }, teams_detail: [] },
    ] as any);
  });

  it("renders exactly one Columns control for the whole page, none inside the tables", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText("Alice Smith")).toBeInTheDocument());

    expect(screen.getAllByRole("button", { name: /Columns/ })).toHaveLength(1);
  });

  it("hides a column in every month section from the single Columns control", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText("Alice Smith")).toBeInTheDocument());
    // Client is hidden by default (the mockup has no Client column): show it first.
    fireEvent.click(screen.getByRole("button", { name: /Columns/ }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Client" }));
    fireEvent.keyDown(document.body, { key: "Escape", code: "Escape" });
    await waitFor(() =>
      expect(screen.getByRole("columnheader", { name: "Client" })).toBeInTheDocument()
    );

    fireEvent.click(screen.getByRole("button", { name: /Columns/ }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Client" }));
    fireEvent.keyDown(document.body, { key: "Escape", code: "Escape" });

    await waitFor(() =>
      expect(screen.queryByRole("columnheader", { name: "Client" })).not.toBeInTheDocument()
    );
    // Untouched columns still render.
    expect(screen.getByRole("columnheader", { name: "Employee" })).toBeInTheDocument();
  });

  it("hides the Client column by default and keeps it available in the Columns menu", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText("Alice Smith")).toBeInTheDocument());

    expect(screen.queryByRole("columnheader", { name: "Client" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Columns/ }));
    const clientToggle = await screen.findByRole("checkbox", { name: "Client" });
    expect(clientToggle).not.toBeChecked();
    fireEvent.click(clientToggle);
    fireEvent.keyDown(document.body, { key: "Escape", code: "Escape" });

    await waitFor(() =>
      expect(screen.getByRole("columnheader", { name: "Client" })).toBeInTheDocument()
    );
  });

  it("shows the grouped-blocks footer hint in By Day mode only", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText("Alice Smith")).toBeInTheDocument());

    const hint = /Multiple overtime blocks on the same day are grouped automatically/;
    expect(screen.getByText(hint)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "List" }));
    await waitFor(() =>
      expect(screen.getByText(/Showing 2 entries across 1 month/)).toBeInTheDocument()
    );
    expect(screen.queryByText(hint)).not.toBeInTheDocument();
  });

  it("shows a Reset filters empty state when filters match nothing and clears the search", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText("Alice Smith")).toBeInTheDocument());

    const search = screen.getByLabelText(/search employee or description/i);
    fireEvent.change(search, { target: { value: "zzz-no-match" } });

    await waitFor(() =>
      expect(screen.getByText("No matching overtime blocks")).toBeInTheDocument()
    );

    const resetButtons = screen.getAllByRole("button", { name: /reset filters/i });
    fireEvent.click(resetButtons[resetButtons.length - 1]);

    await waitFor(() => expect(search).toHaveValue(""));
    await waitFor(() => expect(screen.getByText("Alice Smith")).toBeInTheDocument());
  });

  it("shows a footer counted from the filtered rows", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText("Alice Smith")).toBeInTheDocument());

    expect(screen.getByText(/Showing 2 days \(2 blocks\) across 1 month/)).toBeInTheDocument();
    expect(screen.getByText(/5\.0h total/)).toBeInTheDocument();
  });

  it("clears stale selection and blocks filtered export while search is debouncing", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText("Alice Smith")).toBeInTheDocument());

    const initialSelectionControls = screen.getAllByRole("checkbox");
    const selectionControlCount = initialSelectionControls.length;
    fireEvent.click(initialSelectionControls[1]);
    expect(screen.getByRole("button", { name: /^approve$/i })).toBeInTheDocument();

    vi.useFakeTimers();
    try {
      const search = screen.getByLabelText(/search employee or description/i);
      const exportButton = screen.getByRole("button", { name: /export/i });
      fireEvent.change(search, { target: { value: "bob" } });

      expect(exportButton).toBeDisabled();
      expect(screen.getByText("Alice Smith")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^approve$/i })).not.toBeInTheDocument();
      const pendingSelectionControls = screen.getAllByRole("checkbox");
      expect(pendingSelectionControls).toHaveLength(selectionControlCount);
      pendingSelectionControls.forEach((checkbox) => expect(checkbox).toBeDisabled());

      fireEvent.click(screen.getByRole("button", { name: "List" }));
      const pendingListControls = screen.getAllByRole("checkbox");
      expect(pendingListControls).toHaveLength(selectionControlCount);
      pendingListControls.forEach((checkbox) => expect(checkbox).toBeDisabled());

      act(() => vi.advanceTimersByTime(250));

      expect(screen.queryByText("Alice Smith")).not.toBeInTheDocument();
      expect(screen.getByText("Bob Jones")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^approve$/i })).not.toBeInTheDocument();
      expect(exportButton).toBeEnabled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("overtime footer says entries, not days/blocks, when grouping is not By Day", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText("Alice Smith")).toBeInTheDocument());
    expect(screen.getByText(/Showing 2 days \(2 blocks\) across 1 month/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "List" }));
    await waitFor(() =>
      expect(screen.getByText(/Showing 2 entries across 1 month/)).toBeInTheDocument()
    );
    expect(screen.getByText(/5\.0h total/)).toBeInTheDocument();
    expect(screen.queryByText(/2 days \(2 blocks\)/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "By Team" }));
    await waitFor(() =>
      expect(screen.getByText(/Showing 2 entries across 1 month/)).toBeInTheDocument()
    );
    expect(screen.getByText(/5\.0h total/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "By Day" }));
    await waitFor(() =>
      expect(screen.getByText(/Showing 2 days \(2 blocks\) across 1 month/)).toBeInTheDocument()
    );
  });

  it("leave footer counts unique requests and sums section totals, ignoring rejected days", async () => {
    vi.mocked(leaveService.getTeamLogs).mockResolvedValue({
      results: [
        {
          id: 201,
          user: 1,
          user_name: "alice",
          user_full_name: "Alice Smith",
          request_type: "vacation",
          start_date: "2026-11-10",
          end_date: "2026-11-12",
          days_requested: 3,
          status: "rejected",
          reason: "Trip",
          rejection_reason: "No coverage",
          approved_by: null,
          approved_at: null,
          created_at: "2026-11-01T10:00:00Z",
          updated_at: "2026-11-01T10:00:00Z",
        },
        {
          id: 202,
          user: 2,
          user_name: "bob",
          user_full_name: "Bob Jones",
          request_type: "vacation",
          start_date: "2026-11-30",
          end_date: "2026-12-02",
          days_requested: 3,
          status: "approved",
          reason: "Holiday",
          rejection_reason: "",
          approved_by: 1,
          approved_at: "2026-11-20T10:00:00Z",
          created_at: "2026-11-15T10:00:00Z",
          updated_at: "2026-11-20T10:00:00Z",
        },
      ],
      next: null,
      count: 2,
    } as any);
    renderPage();
    await waitFor(() => expect(screen.getByText("Alice Smith")).toBeInTheDocument());

    fireEvent.mouseDown(screen.getByRole("tab", { name: /leave/i }));

    await waitFor(() =>
      expect(screen.getByText(/Showing 2 requests across 2 months/)).toBeInTheDocument()
    );
    // Section totals: Nov clips the cross-month request to 1d (rejected row adds 0),
    // Dec clips to 2d -> 3d total, not the raw 6 days_requested sum.
    expect(screen.getByText(/3d total/)).toBeInTheDocument();
    expect(screen.queryByText(/\(6 days\)/)).not.toBeInTheDocument();
  });

  it("removes legacy per-tab table-visibility keys on mount", async () => {
    const legacyKeys = [
      "table-visibility-team-overview-overtime",
      "table-visibility-team-overview-standby",
      "table-visibility-team-overview-leave",
    ];
    legacyKeys.forEach((key) => localStorage.setItem(key, JSON.stringify({ date: false })));

    renderPage();
    await waitFor(() => expect(screen.getByText("Alice Smith")).toBeInTheDocument());

    legacyKeys.forEach((key) => expect(localStorage.getItem(key)).toBeNull());
  });
});

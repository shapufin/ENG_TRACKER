import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { toast } from "sonner";
import { PmLineManagersPage } from "./PmLineManagersPage";
import { leaveService } from "@/services/leaveService";
import { pmWorkspaceService, type PmLineManagerSummary } from "@/services/pmWorkspaceService";
import type { LeaveRequest } from "@/types";
import { triggerCsvDownload } from "@/lib/pmLeaveUtils";
import { pmMetricsService } from "@/services/pmMetricsService";

vi.mock("@/services/pmMetricsService", () => ({ pmMetricsService: { getSla: vi.fn() } }));

const slaRow = (id: number, breaches: number, judged: number, waiting: number, due_today = 0) => ({
  id,
  breaches,
  waiting,
  due_today,
  types: {
    leave: { judged },
    overtime: { judged: 0 },
    standby: { judged: 0 },
  },
});
const slaResponse = (...line_managers: unknown[]) =>
  ({ line_managers, pending_leave_due: [] }) as never;

vi.mock("@/lib/pmLeaveUtils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pmLeaveUtils")>()),
  triggerCsvDownload: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("@/services/pmWorkspaceService", () => ({
  pmWorkspaceService: {
    getLineManagers: vi.fn(),
    getLeaveWindow: vi.fn(),
  },
}));

vi.mock("@/services/leaveService", () => ({
  leaveService: {
    getPmRequests: vi.fn(),
    approve: vi.fn(),
    reject: vi.fn(),
  },
}));

const lineManagers: PmLineManagerSummary[] = [
  {
    id: 10,
    name: "Bledi Kola",
    team_name: "Alpha",
    seniority: "Lead",
    clients: ["Acme", "Beta"],
    team_size: 4,
    away_today: 1,
    on_leave_today: false,
    pending_leave_count: 2,
    oldest_pending_days: 3,
    balance: { year: 2026, allowance: 20, carry_over: 2, used: 5, pending: 4, remaining: 13 },
  },
  {
    id: 11,
    name: "Elona Deda",
    team_name: "Omega",
    seniority: "Lead",
    clients: ["Gamma"],
    team_size: 3,
    away_today: 0,
    on_leave_today: true,
    pending_leave_count: 0,
    oldest_pending_days: null,
    balance: null,
  },
];

const makePending = (id: number, user = 10, name = "Bledi Kola"): LeaveRequest =>
  ({
    id,
    user,
    user_full_name: name,
    team_name: user === 10 ? "Alpha" : "Omega",
    request_type: "vacation",
    start_date: "2026-12-16",
    end_date: "2026-12-18",
    days_requested: 3,
    status: "pending",
    reason: `Trip #${id}`,
    submitted_at: "2026-12-12T10:00:00Z",
    created_at: "2026-12-12T10:00:00Z",
  }) as LeaveRequest;

const renderPage = () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/pm/line-managers"]}>
        <PmLineManagersPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
};

describe("PmLineManagersPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(pmMetricsService.getSla).mockResolvedValue(
      slaResponse(slaRow(10, 0, 2, 0), slaRow(11, 0, 1, 0))
    );
    vi.mocked(pmWorkspaceService.getLineManagers).mockResolvedValue({
      business_today: "2026-12-15",
      results: lineManagers,
    });
    vi.mocked(pmWorkspaceService.getLeaveWindow).mockResolvedValue({
      business_today: "2026-12-15",
      from: "2026-12-16",
      to: "2026-12-18",
      results: [
        {
          id: 901,
          user_id: 21,
          user_name: "Ana Member",
          is_line_manager: false,
          line_manager_ids: [10],
          team_name: "Alpha",
          seniority: "Mid",
          clients: ["Delta"],
          request_type: "vacation",
          status: "pending",
          start_date: "2026-12-17",
          end_date: "2026-12-17",
          days_in_window: 1,
          days_counted: 1,
          is_half_day: false,
          half_day_period: null,
          decided_by: null,
          decided_at: null,
        },
        {
          id: 902,
          user_id: 11,
          user_name: "Elona Deda",
          is_line_manager: true,
          line_manager_ids: [11],
          team_name: "Omega",
          seniority: "Lead",
          clients: ["Gamma"],
          request_type: "vacation",
          status: "approved",
          start_date: "2026-12-16",
          end_date: "2026-12-16",
          days_in_window: 1,
          days_counted: 1,
          is_half_day: false,
          half_day_period: null,
          decided_by: null,
          decided_at: null,
        },
      ],
    });
    vi.mocked(leaveService.getPmRequests).mockResolvedValue({
      count: 5,
      next: null,
      previous: null,
      results: [
        makePending(1),
        makePending(2),
        makePending(3),
        makePending(4),
        makePending(5, 11, "Elona Deda"),
      ],
    });
  });

  it("exports the filtered manager table with its displayed scope", async () => {
    renderPage();
    const search = await screen.findByRole("searchbox", { name: /search line managers/i });
    fireEvent.change(search, { target: { value: "Bledi" } });
    fireEvent.click(screen.getByRole("button", { name: /export table csv \(1\)/i }));
    const [filename, csv] = vi.mocked(triggerCsvDownload).mock.calls[0];
    expect(filename).toBe("pm-line-managers-2026-12-15.csv");
    expect(csv).toContain("Bledi Kola");
    expect(csv).not.toContain("Elona Deda");
  });

  it("links paired Line Managers to their detail page", async () => {
    renderPage();
    const links = await screen.findAllByRole("link", { name: /Bledi Kola/i });
    expect(links[0]).toHaveAttribute("href", "/pm/line-managers/10");
  });

  it("caps pending queue at 4 rows with real total, View all link, and zero fabricated SLA labels", async () => {
    renderPage();

    const queue = await screen.findByRole("region", { name: "Waiting for your decision" });
    expect(await within(queue).findByText("5 pending")).toBeInTheDocument();
    expect(within(queue).getByText("Showing 1–4 of 5")).toBeInTheDocument();
    expect(within(queue).getByRole("link", { name: /View all/i })).toHaveAttribute(
      "href",
      "/pm/leave"
    );
    expect(within(queue).getAllByText("3d waiting").length).toBeGreaterThan(0);

    // Ensure no fabricated SLA % wording appears.
    expect(screen.queryByText(/SLA %/i)).not.toBeInTheDocument();
  });

  it("lets long team names and client lists wrap so the table fits its card", async () => {
    renderPage();
    const card = await screen.findByRole("region", { name: "Paired Line Managers" });
    const table = await within(card).findByRole("table");
    expect(within(table).getByText("Acme · Beta")).not.toHaveClass("whitespace-nowrap");
    expect(within(table).getByText(/Alpha · 4 members/)).not.toHaveClass("truncate");
    // Tablet with the sidebar open is too narrow for seven columns.
    expect(table.parentElement).toHaveClass("@2xl:block");
  });

  it("shows the decision table only when its card is wide enough, and cards otherwise", async () => {
    renderPage();
    const queue = await screen.findByRole("region", { name: "Waiting for your decision" });
    const table = await within(queue).findByRole("table");
    const wrapper = table.parentElement as HTMLElement;
    expect(wrapper).toHaveClass("@4xl:block");
    expect(wrapper.parentElement).toHaveClass("@container");
    const cards = wrapper.nextElementSibling as HTMLElement;
    expect(cards).toHaveClass("@4xl:hidden");
    // The stacked layout carries the same leave type and balance as the table.
    expect(cards).toHaveTextContent(/annual.*13d left/i);
  });

  it("expands overlap details showing request note, balance projection, overlaps, and clients", async () => {
    renderPage();

    const queue = await screen.findByRole("region", { name: "Waiting for your decision" });
    const table = await within(queue).findByRole("table");
    const expandButtons = await within(table).findAllByRole("button", {
      name: /1 team overlap · \+1 LM/i,
    });
    fireEvent.click(expandButtons[0]);

    expect(await within(table).findByText("Trip #1")).toBeInTheDocument();
    expect(
      within(table).getByText(/13d left · pending days already reserved/i)
    ).toBeInTheDocument();
    expect(within(table).getByText("Ana Member")).toBeInTheDocument();
    expect(within(table).getAllByText("Delta").length).toBeGreaterThan(0);
  });

  it("does not project annual balance deductions for sick leave requests", async () => {
    vi.mocked(leaveService.getPmRequests).mockResolvedValueOnce({
      count: 1,
      next: null,
      previous: null,
      results: [{ ...makePending(20), request_type: "sick" }],
    });
    renderPage();

    const queue = await screen.findByRole("region", { name: "Waiting for your decision" });
    const table = await within(queue).findByRole("table");
    const expandBtn = await within(table).findByRole("button", {
      name: /1 team overlap/i,
    });
    fireEvent.click(expandBtn);

    expect(
      await within(table).findByText(/13d annual left \(unchanged by sick leave\)/i)
    ).toBeInTheDocument();
    expect(within(table).queryByText(/projected .* after approval/i)).not.toBeInTheDocument();
    expect(within(table).queryByText("Trip #20")).not.toBeInTheDocument();
  });

  it("gives Approve and Reject equal, unfilled emphasis in every row", async () => {
    renderPage();

    const queue = await screen.findByRole("region", { name: "Waiting for your decision" });
    await within(queue).findByRole("table");
    const buttons = within(queue).getAllByRole("button", { name: /^(Approve|Reject) leave for/ });
    expect(buttons.length).toBeGreaterThan(0);
    for (const button of buttons) expect(button.className).not.toContain("bg-primary");
  });

  it("approves with expected_status pending and validates inline reject reason", async () => {
    vi.mocked(leaveService.approve).mockResolvedValue({} as LeaveRequest);
    renderPage();

    const queue = await screen.findByRole("region", { name: "Waiting for your decision" });
    const table = await within(queue).findByRole("table");
    const approveBtn = (
      await within(table).findAllByRole("button", {
        name: /Approve leave for Bledi Kola/i,
      })
    )[0];
    fireEvent.click(approveBtn);

    await waitFor(() => expect(leaveService.approve).toHaveBeenCalledWith(1, "pending"));
    expect(toast.success).toHaveBeenCalledWith("Leave request approved.");
    expect(queue).toHaveFocus();
    expect(within(queue).getByText("Decision 1: Leave request approved.")).toBeInTheDocument();
    fireEvent.click(approveBtn);
    await waitFor(() =>
      expect(within(queue).getByText("Decision 2: Leave request approved.")).toBeInTheDocument()
    );

    const rejectBtn = within(table).getAllByRole("button", {
      name: /Reject leave for Bledi Kola/i,
    })[0];
    fireEvent.click(rejectBtn);
    expect(within(table).getByLabelText(/Rejection reason for Bledi Kola/i)).toHaveFocus();
    fireEvent.click(within(table).getByRole("button", { name: "Confirm reject" }));
    expect(within(table).getByRole("alert")).toHaveTextContent(
      "Enter a rejection reason before submitting."
    );
    expect(leaveService.reject).not.toHaveBeenCalled();
    fireEvent.click(within(table).getByRole("button", { name: "Cancel" }));
    expect(rejectBtn).toHaveFocus();
  });

  it("says overlaps are unavailable instead of zero when team leave fails to load", async () => {
    vi.mocked(pmWorkspaceService.getLeaveWindow).mockRejectedValue(new Error("boom"));
    renderPage();

    const queue = await screen.findByRole("region", { name: "Waiting for your decision" });
    const table = await within(queue).findByRole("table");
    expect((await within(table).findAllByText("Overlaps unavailable")).length).toBeGreaterThan(0);
    expect(within(queue).queryByText(/\d+ (team )?overlaps?/)).not.toBeInTheDocument();
  });

  it("does not claim zero overlaps outside the loaded date window", async () => {
    vi.mocked(leaveService.getPmRequests).mockResolvedValue({
      count: 2,
      next: null,
      previous: null,
      results: [
        makePending(1),
        { ...makePending(2), start_date: "2028-03-01", end_date: "2028-03-02" },
      ],
    });
    renderPage();
    const queue = await screen.findByRole("region", { name: "Waiting for your decision" });
    const table = await within(queue).findByRole("table");
    expect(await within(table).findByText("Overlaps unavailable")).toBeInTheDocument();
  });

  it("assigns distinct labels to desktop and mobile rejection inputs", async () => {
    renderPage();
    const queue = await screen.findByRole("region", { name: "Waiting for your decision" });
    const table = await within(queue).findByRole("table");
    fireEvent.click(within(table).getAllByRole("button", { name: /reject leave/i })[0]);
    const inputs = document.querySelectorAll('input[id^="pm-reject-reason-"]');
    expect(inputs).toHaveLength(2);
    expect(new Set(Array.from(inputs, (input) => input.id)).size).toBe(2);
  });

  it("labels the pending CSV export with its loaded scope", async () => {
    renderPage();
    const queue = await screen.findByRole("region", { name: "Waiting for your decision" });
    expect(
      await within(queue).findByRole("button", { name: /export 5 of 5 pending decisions/i })
    ).toBeInTheDocument();
  });

  it.each(["error", "detail"])(
    "shows conflict toast and refetches on a 409 %s body",
    async (key) => {
      vi.mocked(leaveService.reject).mockRejectedValue({
        response: { status: 409, data: { [key]: "This request is no longer pending." } },
      });
      renderPage();

      const queue = await screen.findByRole("region", { name: "Waiting for your decision" });
      const table = await within(queue).findByRole("table");
      const rejectBtn = (
        await within(table).findAllByRole("button", {
          name: /Reject leave for Bledi Kola/i,
        })
      )[0];
      fireEvent.click(rejectBtn);
      fireEvent.change(within(table).getByLabelText(/Rejection reason for Bledi Kola/i), {
        target: { value: "Coverage conflict" },
      });
      fireEvent.click(within(table).getByRole("button", { name: "Confirm reject" }));

      await waitFor(() =>
        expect(leaveService.reject).toHaveBeenCalledWith(1, "Coverage conflict", "pending")
      );
      expect(toast.error).toHaveBeenCalledWith("This request is no longer pending.");
      await waitFor(() => expect(leaveService.getPmRequests).toHaveBeenCalledTimes(2));
    }
  );

  it("filters and searches paired Line Managers by SLA status and search query", async () => {
    renderPage();

    const section = await screen.findByRole("region", { name: "Paired Line Managers" });
    expect((await within(section).findAllByText("Bledi Kola")).length).toBeGreaterThan(0);
    expect(within(section).getAllByText("Elona Deda").length).toBeGreaterThan(0);

    fireEvent.click(within(section).getByRole("button", { name: "Breached (0)" }));
    expect(within(section).getByText("No Line Managers match your filter.")).toBeInTheDocument();

    fireEvent.click(within(section).getByRole("button", { name: "All (2)" }));
    fireEvent.change(
      within(section).getByLabelText("Search Line Managers by name, team, or assigned client"),
      { target: { value: "Gamma" } }
    );
    expect(within(section).getAllByText("Elona Deda").length).toBeGreaterThan(0);

    fireEvent.change(
      within(section).getByLabelText("Search Line Managers by name, team, or assigned client"),
      { target: { value: "zzz-nope" } }
    );
    expect(within(section).getByText("No Line Managers match your filter.")).toBeInTheDocument();
  });

  it("renders distinct error and empty states", async () => {
    vi.mocked(leaveService.getPmRequests).mockRejectedValueOnce(new Error("boom"));
    vi.mocked(pmWorkspaceService.getLineManagers).mockResolvedValueOnce({
      business_today: "2026-12-15",
      results: [],
    });
    renderPage();

    expect(await screen.findByText("Could not load pending leave decisions")).toBeInTheDocument();
    expect(
      await screen.findByText("No Line Managers paired with your account yet.")
    ).toBeInTheDocument();
  });

  it("takes SLA status, filter and CSV from the engagement deadlines, not the queue size", async () => {
    vi.mocked(pmWorkspaceService.getLineManagers).mockResolvedValue({
      business_today: "2026-12-15",
      results: [
        // One overdue request: a small queue the old count called healthy.
        { ...lineManagers[0], sla_status: "healthy", team_queue_count: 1 },
        // Six fresh requests: a long queue the old count called breached.
        { ...lineManagers[1], sla_status: "breached", team_queue_count: 6 },
      ],
    });
    vi.mocked(pmMetricsService.getSla).mockResolvedValue(
      slaResponse(slaRow(10, 1, 1, 1), slaRow(11, 0, 0, 6))
    );
    renderPage();
    const section = await screen.findByRole("region", { name: "Paired Line Managers" });
    expect(
      await within(section).findByRole("button", { name: "Breached (1)" })
    ).toBeInTheDocument();
    expect(within(section).getByRole("button", { name: "Healthy (1)" })).toBeInTheDocument();
    expect(within(section).getByRole("columnheader", { name: "Queue" })).toBeInTheDocument();
    fireEvent.click(within(section).getByRole("button", { name: "Breached (1)" }));
    expect(within(section).queryByText("Elona Deda")).not.toBeInTheDocument();
    fireEvent.click(within(section).getByRole("button", { name: /export table csv \(1\)/i }));
    const csv = vi.mocked(triggerCsvDownload).mock.calls[0][1];
    expect(csv).toContain("SLA status,Queue,");
    expect(csv).toContain("Breached,1,");
  });

  it("says SLA status is unavailable when there is no engagement data", async () => {
    vi.mocked(pmMetricsService.getSla).mockRejectedValue(new Error("off"));
    renderPage();
    const section = await screen.findByRole("region", { name: "Paired Line Managers" });
    expect((await within(section).findAllByText("Unavailable")).length).toBeGreaterThan(0);
    expect(within(section).getByRole("button", { name: "Healthy (0)" })).toBeInTheDocument();
    fireEvent.click(within(section).getByRole("button", { name: /export table csv \(2\)/i }));
    expect(vi.mocked(triggerCsvDownload).mock.calls[0][1]).toContain("Unavailable");
  });

  it("says SLA status is loading, not unavailable, and holds the export until it arrives", async () => {
    vi.mocked(pmMetricsService.getSla).mockReturnValue(new Promise(() => {}));
    renderPage();
    const section = await screen.findByRole("region", { name: "Paired Line Managers" });
    await within(section).findAllByText("Elona Deda");
    expect(within(section).queryByText("Unavailable")).not.toBeInTheDocument();
    expect(within(section).getAllByText("Loading…").length).toBeGreaterThan(0);
    expect(within(section).getByRole("button", { name: "Healthy (…)" })).toBeInTheDocument();
    expect(within(section).getByRole("button", { name: /export table csv/i })).toBeDisabled();
  });
});

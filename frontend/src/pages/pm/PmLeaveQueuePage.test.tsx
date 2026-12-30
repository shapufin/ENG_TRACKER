import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { PmLeaveQueuePage } from "./PmLeaveQueuePage";
import { leaveService } from "@/services/leaveService";
import { pmMetricsService } from "@/services/pmMetricsService";
import { pmWorkspaceService } from "@/services/pmWorkspaceService";
import type { LeaveRequest } from "@/types";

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

vi.mock("@/services/pmMetricsService", () => ({
  pmMetricsService: {
    getSla: vi.fn(),
  },
}));

vi.mock("@/components/ui/select", () => ({
  Select: ({
    value,
    onValueChange,
    children,
  }: {
    value: string;
    onValueChange: (val: string) => void;
    children: React.ReactNode;
  }) => {
    const items: Array<{ value: string; label: string }> = [];
    let id = "";
    const walk = (node: React.ReactNode) => {
      if (!node) return;
      if (Array.isArray(node)) {
        node.forEach(walk);
        return;
      }
      if (typeof node === "object" && "props" in node) {
        const el = node as { props: Record<string, unknown> };
        if (typeof el.props.id === "string") id = el.props.id;
        if (typeof el.props.value === "string" && typeof el.props.children === "string") {
          items.push({ value: el.props.value, label: el.props.children });
        }
        walk(el.props.children as React.ReactNode);
      }
    };
    walk(children);
    return (
      <select id={id} value={value} onChange={(e) => onValueChange(e.target.value)}>
        {items.map((item) => (
          <option key={item.value} value={item.value}>
            {item.label}
          </option>
        ))}
      </select>
    );
  },
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: React.ReactNode }) => children,
  SelectItem: () => null,
}));

const makeReq = (overrides: Partial<LeaveRequest>): LeaveRequest =>
  ({
    id: 1,
    user: 10,
    user_full_name: "Bledi Kola",
    team_name: "Alpha",
    request_type: "vacation",
    start_date: "2026-12-16",
    end_date: "2026-12-18",
    days_requested: 3,
    status: "pending",
    submitted_at: "2026-12-12T10:00:00Z",
    created_at: "2026-12-12T10:00:00Z",
    ...overrides,
  }) as LeaveRequest;

const renderPage = () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/pm/leave"]}>
        <PmLeaveQueuePage />
      </MemoryRouter>
    </QueryClientProvider>
  );
  return client;
};

describe("PmLeaveQueuePage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(pmWorkspaceService.getLineManagers).mockResolvedValue({
      business_today: "2026-12-15",
      results: [
        {
          id: 10,
          name: "Bledi Kola",
          team_name: "Alpha",
          seniority: "Lead",
          clients: ["Acme"],
          team_size: 4,
          away_today: 0,
          on_leave_today: false,
          pending_leave_count: 1,
          oldest_pending_days: 3,
          balance: { year: 2026, allowance: 20, carry_over: 0, used: 2, pending: 3, remaining: 15 },
        },
      ],
    });
    vi.mocked(pmWorkspaceService.getLeaveWindow).mockResolvedValue({
      business_today: "2026-12-15",
      from: "2026-12-16",
      to: "2026-12-18",
      results: [],
    });
    vi.mocked(leaveService.getPmRequests).mockResolvedValue({
      count: 25,
      next: "?page=2",
      previous: null,
      results: [makeReq({ id: 1 })],
    });
    vi.mocked(pmMetricsService.getSla).mockResolvedValue({
      business_today: "2026-12-15",
      line_managers: [],
      own_decisions: {},
      pending_leave_due: [],
    } as never);
  });

  it("keeps the filters in the toolbar of the table card", async () => {
    renderPage();
    const card = await screen.findByRole("region", { name: "Waiting for your decision" });
    expect(within(card).getByRole("group", { name: "Leave queue filters" })).toBeInTheDocument();
  });

  it("keeps the same filter controls when switching to history and back", async () => {
    renderPage();
    const status = await screen.findByLabelText("Status");
    fireEvent.change(status, { target: { value: "approved" } });
    await screen.findByRole("region", { name: "Line Manager leave history" });
    expect(screen.getByLabelText("Status")).toBe(status);
    fireEvent.change(status, { target: { value: "pending" } });
    await screen.findByRole("region", { name: "Waiting for your decision" });
    expect(screen.getByLabelText("Status")).toBe(status);
  });

  it("does not offer the CSV once a refresh has failed", async () => {
    const client = renderPage();
    const exportButton = await screen.findByRole("button", { name: /pending decisions \(CSV\)/ });
    await waitFor(() => expect(exportButton).toBeEnabled());
    vi.mocked(leaveService.getPmRequests).mockRejectedValue({ response: { status: 403 } });
    await client.refetchQueries();
    await screen.findByText("Could not load pending leave decisions");
    expect(exportButton).toBeDisabled();
  });

  it("steps back a page when the current one no longer exists", async () => {
    renderPage();
    await screen.findByText("Page 1 of 2");
    vi.mocked(leaveService.getPmRequests).mockImplementation((params) =>
      params?.page === 2
        ? Promise.reject({ response: { status: 404 } })
        : Promise.resolve({ count: 25, next: "?page=2", previous: null, results: [makeReq({})] })
    );
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() =>
      expect(leaveService.getPmRequests).toHaveBeenCalledWith(expect.objectContaining({ page: 2 }))
    );
    expect(await screen.findByText("Page 1 of 2")).toBeInTheDocument();
    expect(screen.queryByText("Could not load pending leave decisions")).not.toBeInTheDocument();
  });

  it("counts the rows from where the page starts", async () => {
    renderPage();
    const queue = await screen.findByRole("region", { name: "Waiting for your decision" });
    expect(await within(queue).findByText("Showing 1–1 of 25")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await within(queue).findByText("Showing 21–21 of 25")).toBeInTheDocument();
  });

  it("renders pending queue with approve action and pagination", async () => {
    vi.mocked(leaveService.approve).mockResolvedValue(makeReq({ id: 1, status: "approved" }));
    renderPage();

    const queue = await screen.findByRole("region", { name: "Waiting for your decision" });
    expect(await screen.findByText("25 requests")).toBeInTheDocument();
    expect(await screen.findByText("Page 1 of 2")).toBeInTheDocument();

    const table = await within(queue).findByRole("table");
    const approveBtn = await within(table).findByRole("button", {
      name: /Approve leave for Bledi Kola/i,
    });
    fireEvent.click(approveBtn);
    await waitFor(() => expect(leaveService.approve).toHaveBeenCalledWith(1, "pending"));

    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() =>
      expect(leaveService.getPmRequests).toHaveBeenCalledWith({
        page: 2,
        page_size: 20,
        status: "pending",
      })
    );
  });

  it("hides the previous pending decisions while a new request type loads", async () => {
    vi.mocked(leaveService.getPmRequests).mockImplementation((params) =>
      params?.request_type
        ? new Promise(() => {})
        : Promise.resolve({ count: 1, next: null, previous: null, results: [makeReq({ id: 1 })] })
    );
    renderPage();
    const queue = await screen.findByRole("region", { name: "Waiting for your decision" });
    expect(
      (await within(queue).findAllByRole("button", { name: /Approve leave for/i }))[0]
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Request type"), { target: { value: "sick" } });
    await waitFor(() =>
      expect(screen.queryAllByRole("button", { name: /Approve leave for/i })).toHaveLength(0)
    );
  });

  it("resets to page 1 on status/type/year filter changes and shows read-only history rows", async () => {
    vi.mocked(leaveService.getPmRequests).mockImplementation(async (params) => {
      if (params?.status === "approved") {
        return {
          count: 1,
          next: null,
          previous: null,
          results: [
            makeReq({
              id: 9,
              status: "approved",
              approved_by_name: "PM Owner",
              approved_at: "2026-12-14T11:00:00Z",
              reason: "Family trip",
              rejection_reason: "Private decision",
            }),
          ],
        };
      }
      return { count: 25, next: "?page=2", previous: null, results: [makeReq({ id: 1 })] };
    });

    renderPage();
    await screen.findByText("Page 1 of 2");
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() =>
      expect(leaveService.getPmRequests).toHaveBeenCalledWith({
        page: 2,
        page_size: 20,
        status: "pending",
      })
    );

    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "approved" } });
    const history = await screen.findByRole("region", { name: "Line Manager leave history" });
    expect(within(history).getAllByText("PM Owner").length).toBeGreaterThan(0);
    expect(within(history).queryByText(/Family trip|Private decision/)).not.toBeInTheDocument();
    expect(within(history).queryByRole("button", { name: /Approve/i })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Request type"), { target: { value: "sick" } });
    await waitFor(() =>
      expect(leaveService.getPmRequests).toHaveBeenLastCalledWith({
        page: 1,
        page_size: 20,
        status: "approved",
        request_type: "sick",
      })
    );
  });

  it("shows the real SLA due status per request", async () => {
    vi.mocked(leaveService.getPmRequests).mockResolvedValue({
      count: 3,
      next: null,
      previous: null,
      results: [
        makeReq({ id: 1, submitted_at: "2026-12-12T10:00:00Z" }),
        makeReq({
          id: 2,
          user: 11,
          user_full_name: "Elona Deda",
          submitted_at: "2026-12-14T10:00:00Z",
        }),
        makeReq({
          id: 3,
          user: 12,
          user_full_name: "Geri Hoxha",
          submitted_at: "2026-12-10T10:00:00Z",
        }),
      ],
    });
    vi.mocked(pmMetricsService.getSla).mockResolvedValue({
      business_today: "2026-12-15",
      line_managers: [],
      own_decisions: {},
      pending_leave_due: [
        { leave_request_id: 1, due_on: "2026-12-14", due_status: "overdue" },
        { leave_request_id: 2, due_on: "2026-12-15", due_status: "due_today" },
        { leave_request_id: 3, due_on: "2026-12-18", due_status: "on_track" },
      ],
    } as never);
    renderPage();

    const queue = await screen.findByRole("region", { name: "Waiting for your decision" });
    expect(
      (await within(queue).findAllByText(/Overdue · due 14\/12\/2026/)).length
    ).toBeGreaterThan(0);
    expect(within(queue).getAllByText("Due today").length).toBeGreaterThan(0);
    expect(within(queue).getAllByText(/Due 18\/12\/2026/).length).toBeGreaterThan(0);
    expect(within(queue).queryByText(/5d waiting/)).not.toBeInTheDocument();
  });

  it("falls back to neutral waiting time when the SLA feed fails", async () => {
    vi.mocked(pmMetricsService.getSla).mockRejectedValue(new Error("sla down"));
    renderPage();

    const queue = await screen.findByRole("region", { name: "Waiting for your decision" });
    expect((await within(queue).findAllByText("3d waiting")).length).toBeGreaterThan(0);
    expect(within(queue).queryByText(/Overdue|Due today/)).not.toBeInTheDocument();
  });
});

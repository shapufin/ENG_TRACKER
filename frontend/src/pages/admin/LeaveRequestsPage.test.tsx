import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AxiosError } from "axios";
import { Profiler } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { leaveService } from "@/services/leaveService";
import type { AdminLeaveUserSummary, LeaveRequest } from "@/types";
import { LeaveRequestsPage } from "./LeaveRequestsPage";

vi.mock("@/context/PermissionContext", () => ({ usePermissions: () => ({ isAdmin: true }) }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: 999 } }) }));
vi.mock("@/services/userService", () => ({
  userService: {
    getUsers: async () => ({ results: [] }),
    getItalianTeamLeaders: async () => [],
    getAlbanianTeamLeaders: async () => [],
  },
}));
vi.mock("@/services/leaveService", () => ({
  leaveService: {
    getAdminRequests: vi.fn(),
    getAdminUserSummaries: vi.fn(),
    approve: vi.fn(),
    reject: vi.fn(),
  },
}));

afterEach(() => vi.unstubAllGlobals());

function CurrentSearch() {
  return <output aria-label="Current query string">{useLocation().search}</output>;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    }
  );
});

it("shows complete leave KPIs and keeps them in sync with the page filters", async () => {
  const allCounts = {
    total: 120,
    pending: 7,
    approved: 100,
    rejected: 13,
    vacation: 90,
    sick: 21,
    recovery_holiday: 9,
  };
  const vacationCounts = {
    ...allCounts,
    total: 90,
    pending: 3,
    approved: 80,
    rejected: 7,
    sick: 0,
    recovery_holiday: 0,
  };
  const fetchRequests = vi.mocked(leaveService.getAdminRequests);
  fetchRequests.mockImplementation(async ({ status, request_type } = {}) => {
    const counts = request_type === "vacation" ? vacationCounts : allCounts;
    return {
      count: status === "pending" ? counts.pending : counts.total,
      next: null,
      previous: null,
      results: [],
      status_counts: counts,
    };
  });
  vi.mocked(leaveService.getAdminUserSummaries).mockResolvedValue({
    count: 0,
    next: null,
    previous: null,
    results: [],
  });

  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/admin/leave-requests?source=dashboard"]}>
        <LeaveRequestsPage />
        <CurrentSearch />
      </MemoryRouter>
    </QueryClientProvider>
  );

  const kpis = within(await screen.findByRole("region", { name: "Leave request totals" }));
  expect(kpis.getByRole("button", { name: /^Total requests/, pressed: true })).toBeInstanceOf(
    HTMLButtonElement
  );
  expect(kpis.getByText("120")).toBeInTheDocument();
  expect(
    kpis.getByText("By type: Vacation 90 · Sick Leave 21 · Recovery Holiday 9")
  ).toBeInTheDocument();
  const pending = kpis.getByRole("button", { name: "Pending 7", pressed: false });
  expect(kpis.getByRole("button", { name: "Approved 100", pressed: false })).toBeInTheDocument();
  expect(kpis.getByRole("button", { name: "Rejected 13", pressed: false })).toBeInTheDocument();

  fireEvent.click(pending);
  await waitFor(() =>
    expect(fetchRequests).toHaveBeenLastCalledWith({ page: 1, page_size: 50, status: "pending" })
  );
  expect(kpis.getByRole("button", { name: "Pending 7", pressed: true })).toBeInTheDocument();
  await screen.findByRole("button", { name: "All Requests (7)" });
  expect(kpis.getByText("120")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Vacation" }));
  await waitFor(() =>
    expect(fetchRequests).toHaveBeenLastCalledWith({
      page: 1,
      page_size: 50,
      status: "pending",
      request_type: "vacation",
    })
  );
  expect(await kpis.findByRole("button", { name: "Pending 3", pressed: true })).toBeInTheDocument();
  expect(kpis.getByText("90")).toBeInTheDocument();
  expect(
    kpis.getByText("By type: Vacation 90 · Sick Leave 0 · Recovery Holiday 0")
  ).toBeInTheDocument();

  expect(screen.getByLabelText("Current query string")).toHaveTextContent(
    "?source=dashboard&status=pending"
  );
  fireEvent.click(kpis.getByRole("button", { name: /^Total requests/, pressed: false }));

  await waitFor(() =>
    expect(fetchRequests).toHaveBeenLastCalledWith({
      page: 1,
      page_size: 50,
      request_type: "vacation",
    })
  );
  expect(screen.getByLabelText("Current query string").textContent).toBe("?source=dashboard");
  expect(kpis.getByRole("button", { name: /^Total requests/, pressed: true })).toBeInTheDocument();
  expect(kpis.getByRole("button", { name: "Pending 3", pressed: false })).toBeInTheDocument();
});

const employee: AdminLeaveUserSummary = {
  user_id: 42,
  user_name: "nora",
  user_full_name: "Nora Example",
  request_count: 1,
  pending_count: 1,
  approved_count: 0,
  rejected_count: 0,
  vacation_count: 1,
  sick_count: 0,
  recovery_holiday_count: 0,
  approved_vacation_days: 0,
  pending_vacation_days: 1,
  approved_sick_days: 0,
  pending_sick_days: 0,
  approved_recovery_holiday_days: 0,
  pending_recovery_holiday_days: 0,
  vacation_available_balance: 9,
};

const request: LeaveRequest = {
  id: 101,
  user: 42,
  user_name: "nora",
  user_full_name: "Nora Example",
  request_type: "vacation",
  start_date: "2026-12-07",
  end_date: "2026-12-07",
  days_requested: 1,
  status: "pending",
  reason: "",
  approved_by: null,
  approved_at: null,
  rejection_reason: "",
  created_at: "2026-12-01T10:00:00Z",
  updated_at: "2026-12-01T10:00:00Z",
};

function renderEmployeePage({ paginated = false } = {}) {
  let currentRequest = request;
  vi.mocked(leaveService.getAdminRequests).mockImplementation(async ({ user } = {}) => ({
    count: user || !paginated ? 1 : 51,
    next: null,
    previous: null,
    results: [currentRequest],
  }));
  vi.mocked(leaveService.getAdminUserSummaries).mockImplementation(async ({ page, user } = {}) => ({
    count: user || !paginated ? 1 : 51,
    next: null,
    previous: null,
    results: [
      paginated && page === 1
        ? { ...employee, user_id: 43, user_full_name: "First Page Employee" }
        : employee,
    ],
  }));

  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/admin/leave-requests"]}>
        <LeaveRequestsPage />
      </MemoryRouter>
    </QueryClientProvider>
  );

  return () => {
    currentRequest = { ...request, status: "approved" };
    return currentRequest;
  };
}

it("explains employee totals and current balances before a date range is selected", async () => {
  renderEmployeePage();
  expect(
    await screen.findByText(
      /used and reserved totals include all counted days of requests that match the filters/i
    )
  ).toBeInTheDocument();
  expect(
    screen.getByText(/vacation balance shows the days currently available/i)
  ).toBeInTheDocument();
  expect(screen.queryByText(/the range total counts only/i)).not.toBeInTheDocument();
});

it.each(["approve", "reject"] as const)(
  "refreshes all four leave queries after a stale %s",
  async (decision) => {
    const markApproved = renderEmployeePage();
    vi.mocked(leaveService[decision]).mockImplementationOnce(async () => {
      markApproved();
      throw Object.assign(new AxiosError("Request status changed"), { response: { status: 409 } });
    });

    fireEvent.click(await screen.findByRole("button", { name: "View Vacations for Nora Example" }));
    const action = await screen.findByRole("button", {
      name: new RegExp(`^${decision} leave from`, "i"),
    });
    const fetchRequests = vi.mocked(leaveService.getAdminRequests);
    const fetchSummaries = vi.mocked(leaveService.getAdminUserSummaries);
    const requestsBeforeDecision = fetchRequests.mock.calls.length;
    const summariesBeforeDecision = fetchSummaries.mock.calls.length;

    fireEvent.click(action);
    if (decision === "reject") {
      fireEvent.change(screen.getByPlaceholderText(/Reason for rejection/), {
        target: { value: "Shift coverage" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Reject Request" }));
    }

    await waitFor(() => expect(action).not.toBeInTheDocument());
    expect(fetchRequests.mock.calls.slice(requestsBeforeDecision)).toEqual(
      expect.arrayContaining([
        [{ page: 1, page_size: 50 }],
        [{ user: "42", page_size: 100, page: 1 }],
      ])
    );
    expect(fetchSummaries.mock.calls.slice(summariesBeforeDecision)).toEqual(
      expect.arrayContaining([[{ page: 1, page_size: 50 }], [{ user: "42", page_size: 1 }]])
    );
  }
);

it("keeps By Employee on page 2 when approving a request from the employee modal", async () => {
  const markApproved = renderEmployeePage({ paginated: true });
  vi.mocked(leaveService.approve).mockImplementationOnce(async () => markApproved());

  await screen.findByText(/Page 1 of 2/);
  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  fireEvent.click(await screen.findByRole("button", { name: "View Vacations for Nora Example" }));
  const approve = await screen.findByRole("button", { name: /^Approve leave from/ });
  fireEvent.click(approve);

  await waitFor(() => expect(approve).not.toBeInTheDocument());
  expect(screen.getByText(/Page 2 of 2/)).toBeInTheDocument();
  expect(screen.queryByText("First Page Employee")).not.toBeInTheDocument();
});

const summaryErrorTitle = "Failed to load employee summaries";

function renderPaginationPage(onRender: () => void = () => undefined) {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={["/admin/leave-requests"]}>
        <Profiler id="leave-requests" onRender={onRender}>
          <LeaveRequestsPage />
        </Profiler>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

it("starts each view on page 1 when switching from the other view's later page", async () => {
  const fetchRequests = vi.mocked(leaveService.getAdminRequests);
  fetchRequests.mockResolvedValue({ count: 201, next: null, previous: null, results: [request] });
  const fetchSummaries = vi.mocked(leaveService.getAdminUserSummaries);
  fetchSummaries.mockResolvedValue({ count: 51, next: null, previous: null, results: [employee] });
  renderPaginationPage();

  fireEvent.click(await screen.findByRole("button", { name: "All Requests (201)" }));
  fireEvent.click(screen.getByRole("button", { name: "Last page" }));
  await waitFor(() => expect(fetchRequests).toHaveBeenLastCalledWith({ page: 5, page_size: 50 }));
  fireEvent.click(screen.getByRole("button", { name: "All Requests (201)", pressed: true }));
  expect(screen.getByText(/Page 5 of 5/)).toBeInTheDocument();

  const summariesBeforeSwitch = fetchSummaries.mock.calls.length;
  fireEvent.click(screen.getByRole("button", { name: "By Employee" }));
  await waitFor(() =>
    expect(fetchSummaries.mock.calls.slice(summariesBeforeSwitch)).toEqual([
      [{ page: 1, page_size: 50 }],
    ])
  );
  await screen.findByText(/Page 1 of 2/);

  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  await waitFor(() => expect(fetchSummaries).toHaveBeenLastCalledWith({ page: 2, page_size: 50 }));
  fireEvent.click(screen.getByRole("button", { name: "By Employee", pressed: true }));
  expect(screen.getByText(/Page 2 of 2/)).toBeInTheDocument();

  const requestsBeforeSwitch = fetchRequests.mock.calls.length;
  fireEvent.click(screen.getByRole("button", { name: "All Requests (201)" }));
  await waitFor(() =>
    expect(fetchRequests.mock.calls.slice(requestsBeforeSwitch)).toEqual([
      [{ page: 1, page_size: 50 }],
    ])
  );
  expect(await screen.findByText(/Page 1 of 5/)).toBeInTheDocument();
});

it("recovers from a page-2 summary 404 without committing an error card", async () => {
  vi.mocked(leaveService.getAdminRequests).mockResolvedValue({
    count: 51,
    next: null,
    previous: null,
    results: [request],
  });
  const fetchSummaries = vi.mocked(leaveService.getAdminUserSummaries);
  fetchSummaries.mockImplementation(async ({ page } = {}) => {
    if (page === 2) {
      throw Object.assign(new AxiosError("Invalid page"), { response: { status: 404 } });
    }
    return { count: 51, next: null, previous: null, results: [employee] };
  });
  const errorCardCommits = vi.fn();
  renderPaginationPage(() => {
    if (screen.queryByText(summaryErrorTitle)) errorCardCommits();
  });

  await screen.findByText(/Page 1 of 2/);
  fireEvent.click(screen.getByRole("button", { name: "Next page" }));

  await waitFor(() =>
    expect(fetchSummaries.mock.calls).toEqual([
      [{ page: 1, page_size: 50 }],
      [{ page: 2, page_size: 50 }],
      [{ page: 1, page_size: 50 }],
    ])
  );
  expect(await screen.findByText(/Page 1 of 2/)).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "View Vacations for Nora Example" })
  ).toBeInTheDocument();
  expect(errorCardCommits).not.toHaveBeenCalled();
});

it.each([
  { status: 404, failingPage: 1 },
  { status: 500, failingPage: 2 },
])("shows a summary HTTP $status error on page $failingPage", async ({ status, failingPage }) => {
  vi.mocked(leaveService.getAdminRequests).mockResolvedValue({
    count: 51,
    next: null,
    previous: null,
    results: [request],
  });
  const fetchSummaries = vi.mocked(leaveService.getAdminUserSummaries);
  fetchSummaries.mockImplementation(async ({ page } = {}) => {
    if (page === failingPage) {
      throw Object.assign(new AxiosError("Summary fetch failed"), { response: { status } });
    }
    return { count: 51, next: null, previous: null, results: [employee] };
  });
  renderPaginationPage();

  if (failingPage === 2) {
    await screen.findByText(/Page 1 of 2/);
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  }

  expect(await screen.findByText(summaryErrorTitle)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  expect(fetchSummaries).toHaveBeenLastCalledWith({ page: failingPage, page_size: 50 });
});

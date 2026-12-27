import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { leaveService } from "@/services/leaveService";
import { pmWorkspaceService } from "@/services/pmWorkspaceService";
import { pmMetricsService } from "@/services/pmMetricsService";
import { PmLineManagerLeaveDrawer } from "./PmLineManagerLeaveDrawer";
import type { LeaveRequest } from "@/types";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/services/leaveService", () => ({
  leaveService: { getPmRequests: vi.fn(), approve: vi.fn(), reject: vi.fn() },
}));
vi.mock("@/services/pmWorkspaceService", () => ({
  pmWorkspaceService: { getLeaveWindow: vi.fn() },
}));
vi.mock("@/services/pmMetricsService", () => ({
  pmMetricsService: { getSla: vi.fn() },
}));
vi.mock("@/components/ui/select", () => ({
  Select: ({
    children,
    value,
    onValueChange,
    name,
  }: {
    children: React.ReactNode;
    value: string;
    onValueChange: (value: string) => void;
    name: string;
  }) => (
    <select aria-label={name} value={value} onChange={(event) => onValueChange(event.target.value)}>
      {children}
    </select>
  ),
  SelectTrigger: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  SelectItem: ({ value, children }: { value: string; children: React.ReactNode }) => (
    <option value={value}>{children}</option>
  ),
}));

const manager = {
  id: 3,
  name: "Manager A",
  team_name: "Alpha",
  balance: {
    year: 2026,
    allowance: 20,
    carry_over: 2,
    used: 5,
    pending: 2,
    remaining: 15,
  },
} as never;

const request = (overrides: Partial<LeaveRequest>): LeaveRequest =>
  ({
    id: 8,
    user: 3,
    user_full_name: "Manager A",
    start_date: "2026-12-28",
    end_date: "2026-12-29",
    status: "approved",
    request_type: "vacation",
    days_requested: 2,
    reason: "Manager note",
    approved_at: "2026-12-20T09:00:00Z",
    approved_by_name: "PM Owner",
    ...overrides,
  }) as LeaveRequest;

const emptyPage = { count: 0, next: null, previous: null, results: [] };

const renderDrawer = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <PmLineManagerLeaveDrawer manager={manager} today="2026-12-22" />
    </QueryClientProvider>
  );
  fireEvent.click(screen.getByRole("button", { name: /Leave history & balance/i }));
};

describe("PmLineManagerLeaveDrawer", () => {
  it("loads paired manager history, balance hero and restores focus on close", async () => {
    vi.mocked(leaveService.getPmRequests).mockImplementation(async (params) => {
      if (params?.status === "pending") return emptyPage;
      if (params?.status === "approved") return { ...emptyPage, count: 1, results: [request({})] };
      return { ...emptyPage, count: 1, results: [request({})] };
    });
    vi.mocked(pmMetricsService.getSla).mockResolvedValue({
      business_today: "2026-12-22",
      window_days: 30,
      line_managers: [],
      own_decisions: {},
      pending_leave_due: [],
    } as never);
    renderDrawer();
    expect((await screen.findAllByText(/28\/12\/2026/)).length).toBeGreaterThan(0);
    expect(screen.queryByText("Manager note")).not.toBeInTheDocument();
    expect(screen.getAllByText(/Decided by PM Owner · /).length).toBeGreaterThan(0);
    expect(screen.getByText("15")).toBeInTheDocument();
    expect(screen.getByText("2025 carry-over")).toBeInTheDocument();
    expect(
      screen.getByText(/Showing the full history while you are paired with Manager A/i)
    ).toBeInTheDocument();
    expect(leaveService.getPmRequests).toHaveBeenCalledWith({ user: 3, page: 1, page_size: 20 });
    fireEvent.change(screen.getByRole("combobox", { name: "History status" }), {
      target: { value: "pending" },
    });
    expect(await screen.findByRole("combobox", { name: "History status" })).toHaveValue("pending");
    await waitFor(() =>
      expect(leaveService.getPmRequests).toHaveBeenCalledWith({
        user: 3,
        page: 1,
        page_size: 20,
        status: "pending",
      })
    );
    expect(screen.getByRole("button", { name: "Next" }).closest(".overflow-y-auto")).not.toBeNull();
    const dialog = screen.getByRole("dialog");
    const title = document.getElementById(dialog.getAttribute("aria-labelledby") ?? "");
    expect(title?.closest(".overflow-y-auto")).toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(await screen.findByRole("button", { name: /Leave history & balance/i })).toHaveFocus();
  });

  it("approves a pending request inside the drawer and refreshes the queue", async () => {
    const pendingReq = request({
      id: 11,
      status: "pending",
      approved_at: null,
      approved_by_name: undefined,
    });
    vi.mocked(leaveService.getPmRequests).mockImplementation(async (params) => {
      if (params?.status === "pending") return { ...emptyPage, count: 1, results: [pendingReq] };
      return emptyPage;
    });
    vi.mocked(pmWorkspaceService.getLeaveWindow).mockResolvedValue({
      business_today: "2026-12-22",
      from: "2026-12-28",
      to: "2026-12-29",
      results: [],
    });
    vi.mocked(pmMetricsService.getSla).mockResolvedValue({
      business_today: "2026-12-22",
      window_days: 30,
      line_managers: [],
      own_decisions: {},
      pending_leave_due: [{ leave_request_id: 11, due_on: "2026-12-27", due_status: "on_track" }],
    } as never);
    vi.mocked(leaveService.approve).mockResolvedValue(pendingReq);
    renderDrawer();

    const section = await screen.findByRole("region", { name: "Pending your decision" });
    const approve = (
      await within(section).findAllByRole("button", {
        name: /Approve leave for Manager A/i,
      })
    )[0];
    fireEvent.click(approve);
    await waitFor(() => expect(leaveService.approve).toHaveBeenCalledWith(11, "pending"));
  });
});

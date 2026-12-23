import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { pmWorkspaceService, type PmWorkspaceLeaveRow } from "@/services/pmWorkspaceService";
import { PmUpcomingApprovedLeave } from "./PmUpcomingApprovedLeave";

vi.mock("@/services/pmWorkspaceService", () => ({
  pmWorkspaceService: { getLeaveWindow: vi.fn() },
}));

const row = (overrides: Partial<PmWorkspaceLeaveRow>) =>
  ({
    id: 1,
    user_id: 3,
    status: "approved",
    request_type: "vacation",
    start_date: "2026-12-28",
    end_date: "2026-12-29",
    days_counted: 2,
    days_in_window: 2,
    decided_by: "PM Owner",
    decided_at: "2026-12-19T09:00:00Z",
    ...overrides,
  }) as PmWorkspaceLeaveRow;

const page = (results: PmWorkspaceLeaveRow[]) => ({
  results,
  from: "2026-12-22",
  to: "2028-01-25",
  business_today: "2026-12-22",
});

const renderList = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <PmUpcomingApprovedLeave managerId={3} managerName="Manager A" today="2026-12-22" />
    </QueryClientProvider>
  );

describe("PmUpcomingApprovedLeave", () => {
  beforeEach(() => vi.clearAllMocks());

  it("lists only this Line Manager's approved leave, with no decision controls", async () => {
    vi.mocked(pmWorkspaceService.getLeaveWindow).mockResolvedValue(
      page([
        row({}),
        row({ id: 2, status: "pending", start_date: "2027-02-01", end_date: "2027-02-02" }),
        row({ id: 3, user_id: 21, start_date: "2027-03-01", end_date: "2027-03-02" }),
      ])
    );
    renderList();
    expect(await screen.findByText(/28\/12\/2026/)).toBeInTheDocument();
    expect(screen.getByText(/2 days/)).toBeInTheDocument();
    expect(screen.getByText(/by PM Owner/)).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(pmWorkspaceService.getLeaveWindow).toHaveBeenCalledWith({
      from: "2026-12-22",
      to: "2028-01-25",
    });
  });

  it("shows an error with retry, never an empty list, when loading fails", async () => {
    vi.mocked(pmWorkspaceService.getLeaveWindow).mockRejectedValueOnce(new Error("down"));
    renderList();
    expect(await screen.findByText("Approved leave unavailable")).toBeInTheDocument();
    expect(screen.queryByText(/No upcoming approved leave/)).not.toBeInTheDocument();
    vi.mocked(pmWorkspaceService.getLeaveWindow).mockResolvedValue(page([]));
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(await screen.findByText(/No upcoming approved leave/)).toBeInTheDocument();
  });
});

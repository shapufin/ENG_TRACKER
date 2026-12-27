import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MemberTicketRecordsTable } from "./MemberTicketRecordsTable";
import { useTicketKPITickets } from "../pages/hooks/useTicketKPITickets";

vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ user: { id: 1 } }) }));
vi.mock("@/context/PermissionContext", () => ({ usePermissions: () => ({}) }));
vi.mock("../pages/hooks/useMemberIdentity", () => ({ useMemberIdentity: () => ({}) }));
vi.mock("../pages/hooks/useTicketKPITickets", () => ({
  useTicketKPITickets: vi.fn(),
}));

beforeAll(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
});
afterAll(() => vi.unstubAllGlobals());

const hookState = (page: number) => ({
  data: { results: [], count: 20 },
  isLoading: false,
  isFetching: false,
  isError: false,
  page,
  setPage: vi.fn(),
  pageSize: 10,
  setPageSize: vi.fn(),
  pageSizeOptions: [10],
  totalPages: 2,
  totalCount: 20,
  filters: {},
  setFilters: vi.fn(),
  updateFilter: vi.fn(),
  updateDynamicField: vi.fn(),
  resetFilters: vi.fn(),
  availableFields: ["ticket_id", "title"],
  filterOptions: {},
  columns: ["ticket_id", "title"],
  visibleColumns: ["ticket_id", "title"],
  toggleColumn: vi.fn(),
  showColumnMenu: false,
  setShowColumnMenu: vi.fn(),
});

describe("MemberTicketRecordsTable pager", () => {
  it("pages through the server results from a single desktop footer", () => {
    const state = hookState(1);
    vi.mocked(useTicketKPITickets).mockReturnValue(state as never);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemberTicketRecordsTable month="2026-10-01" />
      </QueryClientProvider>
    );

    expect(screen.getByRole("button", { name: "Previous page" })).toBeDisabled();
    expect(screen.getByText(/20 results.*page 1 of 2/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(state.setPage).toHaveBeenCalledExactlyOnceWith(2);
    expect(screen.getByRole("combobox", { name: "Tickets per page" })).toBeInTheDocument();
  });
  it("shows advanced filters in a popover and allows removing active filters", () => {
    const state = {
      ...hookState(1),
      filters: { assignee: "Ana", dynamicFields: { queue: "Helpdesk" } },
      filterOptions: { assignee: ["Ana"], requester: ["Jordan"], queue: ["Helpdesk"] },
    };
    vi.mocked(useTicketKPITickets).mockReturnValue(state as never);
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <MemberTicketRecordsTable year={2026} userId={1} />
      </QueryClientProvider>
    );
    expect(screen.queryByRole("combobox", { name: "Assignee" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove Assignee filter: Ana" }));
    expect(state.updateFilter).toHaveBeenCalledWith("assignee", "");
    fireEvent.click(screen.getByRole("button", { name: "Filters" }));
    expect(screen.getByRole("combobox", { name: "Assignee" })).toBeVisible();
    expect(screen.getByRole("combobox", { name: "Requester" })).toBeVisible();
    expect(screen.getByRole("combobox", { name: "Queue" })).toBeVisible();
  });
});

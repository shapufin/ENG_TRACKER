import React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { MemberTicketRecordsTable } from "./MemberTicketRecordsTable";
import { useTicketKPITickets } from "../pages/hooks/useTicketKPITickets";

vi.mock("@/hooks/useMediaQuery", () => ({ useMediaQuery: () => true }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ user: { id: 1 } }) }));
vi.mock("@/context/PermissionContext", () => ({ usePermissions: () => ({}) }));
vi.mock("../pages/hooks/useMemberIdentity", () => ({ useMemberIdentity: () => ({}) }));
vi.mock("../pages/hooks/useTicketKPITickets", () => ({ useTicketKPITickets: vi.fn() }));

vi.mock("../services/ticketKPIService", () => ({
  ticketKPIService: {
    getLinksForTicket: vi.fn().mockResolvedValue([
      {
        status: "fulfilled",
        value: [
          {
            id: 2,
            overtime_log: 7,
            overtime_date: "2026-11-01",
            overtime_hours: "2.00",
            overtime_user: "ana",
            overtime_client_name: "Example",
            review_status: "confirmed",
          },
        ],
      },
      {
        status: "fulfilled",
        value: [
          {
            id: 3,
            standby_log: 9,
            standby_date: "2026-11-02",
            standby_hours: "1.00",
            standby_user: "ana",
            standby_clients: [],
            review_status: "pending",
          },
        ],
      },
    ]),
  },
}));

const ticket = {
  id: 1,
  ticket_id: "INC-42",
  title: "VPN down",
  status: "Closed",
  priority: "High",
  category: "",
  assignee: "ana",
  requester: "",
  created_at: null,
  resolved_at: null,
  time_to_resolution_hours: 2.5,
  sla_breached: true,
  opened_at: null,
  business_duration_seconds: 5400,
  standby_tagged: true,
  standby_reasons: ["holiday", "after_hours"],
  raw_data: { Resolution_notes: "Reconnected the VPN" },
};

const state = {
  data: { results: [ticket], count: 1 },
  isLoading: false,
  isFetching: false,
  isError: false,
  page: 1,
  setPage: vi.fn(),
  pageSize: 10,
  setPageSize: vi.fn(),
  pageSizeOptions: [10],
  totalPages: 1,
  totalCount: 1,
  filters: {},
  updateFilter: vi.fn(),
  updateDynamicField: vi.fn(),
  resetFilters: vi.fn(),
  availableFields: [],
  filterOptions: {},
};

describe("MemberTicketRecordsTable on phones", () => {
  it("offers a sort control, since cards have no column headers", () => {
    vi.mocked(useTicketKPITickets).mockReturnValue(state as never);
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemberTicketRecordsTable month="2026-11-01" userId={1} />
      </QueryClientProvider>
    );
    expect(screen.getByRole("combobox", { name: "Sort tickets" })).toHaveTextContent(
      "Default order"
    );
  });

  it("renders each ticket as a card instead of a wide table", async () => {
    vi.mocked(useTicketKPITickets).mockReturnValue(state as never);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemberTicketRecordsTable month="2026-11-01" />
      </QueryClientProvider>
    );
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.getByText("INC-42")).toBeInTheDocument();
    expect(screen.getByText("VPN down")).toBeInTheDocument();
    expect(screen.getByText("Closed")).toBeInTheDocument();
    expect(screen.getByText("Breached")).toBeInTheDocument();
    expect(screen.getByText("2.5h")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open ticket INC-42" }));
    const detail = screen.getByRole("dialog", { name: "Ticket INC-42" });
    expect(detail).toHaveTextContent("1h 30m");
    expect(detail).toHaveTextContent("Holiday");
    expect(detail).toHaveTextContent("After hours");
    expect(detail).toHaveTextContent("Reconnected the VPN");
    expect(await within(detail).findByRole("status", { name: "Confirmed" })).toBeVisible();
    expect(within(detail).getByRole("status", { name: "Pending" })).toBeVisible();
    expect(detail).toHaveTextContent("#7 · 2026-11-01 · 2.00h");
    expect(detail).toHaveTextContent("#9 · 2026-11-02 · 1.00h");
  });

  it("shows the empty message without a table", () => {
    vi.mocked(useTicketKPITickets).mockReturnValue({
      ...state,
      data: { results: [], count: 0 },
      totalCount: 0,
    } as never);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemberTicketRecordsTable month="2026-11-01" />
      </QueryClientProvider>
    );
    expect(screen.getByText("No ticket records for this month.")).toBeInTheDocument();
  });
});

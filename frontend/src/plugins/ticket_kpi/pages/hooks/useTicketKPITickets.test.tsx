import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import type { PropsWithChildren } from "react";
import { ticketKPIService } from "../../services/ticketKPIService";
import { useTicketKPITickets, type UseTicketKPITicketsArgs } from "./useTicketKPITickets";

vi.mock("../../services/ticketKPIService", () => ({
  ticketKPIService: { getTickets: vi.fn() },
}));

it("requests the first page immediately after a period or member change", async () => {
  const emptyRecords = {
    count: 0,
    page: 1,
    page_size: 25,
    total_pages: 1,
    results: [],
    available_fields: [],
    filter_options: { status: [], priority: [], category: [], assignee: [], requester: [] },
  };
  vi.mocked(ticketKPIService.getTickets).mockResolvedValue(emptyRecords);
  const client = new QueryClient();
  const { result, rerender } = renderHook(
    (props: UseTicketKPITicketsArgs) => useTicketKPITickets(props),
    {
      initialProps: { month: "2026-11-01", userId: 2 } as UseTicketKPITicketsArgs,
      wrapper: ({ children }: PropsWithChildren) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    }
  );
  act(() => result.current.setPage(3));
  await waitFor(() =>
    expect(ticketKPIService.getTickets).toHaveBeenLastCalledWith(
      expect.objectContaining({ month: "2026-11-01", page: 3, user_id: 2 })
    )
  );
  rerender({ year: 2026, userId: 2 });
  expect(result.current.page).toBe(1);
  await waitFor(() =>
    expect(ticketKPIService.getTickets).toHaveBeenLastCalledWith(
      expect.objectContaining({ year: 2026, page: 1, user_id: 2 })
    )
  );
  act(() => result.current.setPage(2));
  await waitFor(() =>
    expect(ticketKPIService.getTickets).toHaveBeenLastCalledWith(
      expect.objectContaining({ year: 2026, page: 2, user_id: 2 })
    )
  );
  rerender({ year: 2026, userId: 5 });
  expect(result.current.page).toBe(1);
  await waitFor(() =>
    expect(ticketKPIService.getTickets).toHaveBeenLastCalledWith(
      expect.objectContaining({ year: 2026, page: 1, user_id: 5 })
    )
  );
});

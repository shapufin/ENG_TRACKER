import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { leaveService } from "@/services/leaveService";
import { PmLineManagerLeaveDrawer } from "./PmLineManagerLeaveDrawer";

vi.mock("@/services/leaveService", () => ({ leaveService: { getPmRequests: vi.fn() } }));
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

describe("PmLineManagerLeaveDrawer", () => {
  it("loads paired manager history and restores focus on close", async () => {
    vi.mocked(leaveService.getPmRequests).mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [
        {
          id: 8,
          user: 3,
          start_date: "2026-12-28",
          end_date: "2026-12-29",
          status: "approved",
          request_type: "vacation",
          days_requested: 2,
          reason: "Manager note",
        },
      ],
    } as never);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <PmLineManagerLeaveDrawer
          manager={
            {
              id: 3,
              name: "Manager A",
              balance: {
                year: 2026,
                allowance: 20,
                carry_over: 2,
                used: 5,
                pending: 2,
                remaining: 15,
              },
            } as never
          }
        />
      </QueryClientProvider>
    );
    const trigger = screen.getByRole("button", { name: /Leave history & balance/i });
    fireEvent.click(trigger);
    expect(await screen.findByText(/28\/12\/2026/)).toBeInTheDocument();
    expect(screen.queryByText("Manager note")).not.toBeInTheDocument();
    expect(screen.getByText(/15 days remaining/)).toBeInTheDocument();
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
    fireEvent.keyDown(document, { key: "Escape" });
    expect(await screen.findByRole("button", { name: /Leave history & balance/i })).toHaveFocus();
  });
});

import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { overtimeService } from "@/services/overtimeService";
import { TLApprovalDashboard } from "./TLApprovalDashboard";

vi.mock("@/context/PermissionContext", () => ({
  usePermissions: () => ({ canManageTeam: true }),
}));
vi.mock("@/services/userService", () => ({
  userService: { getApprovalPeriodStatus: vi.fn().mockResolvedValue({ status: "open" }) },
}));
vi.mock("@/services/overtimeService", () => ({
  overtimeService: {
    getTeamPending: vi.fn(),
    approve: vi.fn(),
    reject: vi.fn(),
    bulkApprove: vi.fn(),
    bulkReject: vi.fn(),
  },
}));
vi.mock("@/services/standbyService", () => ({
  standbyService: { getTeamPending: vi.fn().mockResolvedValue([]) },
}));
vi.mock("@/services/leaveService", () => ({
  leaveService: { getTeamPending: vi.fn().mockResolvedValue([]) },
}));
vi.mock("@/hooks/usePendingMonths", () => ({
  usePendingMonths: () => ({
    overtime: [],
    standby: [],
    leave: [],
    isLoading: { overtime: false, standby: false, leave: false },
  }),
}));

const people = ["Ann", "Ben", "Cid", "Dee"];
let pending: { id: number; user_name: string }[];

const show = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <TLApprovalDashboard />
      </MemoryRouter>
    </QueryClientProvider>
  );

const row = async (name: string) =>
  (await within(await screen.findByRole("table")).findByText(name)).closest("tr")!;
const tick = async (name: string) => fireEvent.click(within(await row(name)).getByRole("checkbox"));
const bulkButton = (name: string) => screen.getByRole("button", { name });

describe("approvals queue selection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-15T09:00:00Z"));
    Element.prototype.scrollIntoView = vi.fn();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
        unobserve() {}
      }
    );
    pending = people.map((user_name, index) => ({
      id: 11 + index,
      user_name,
      date: "2026-12-01",
      hours: "2.00",
      status: "pending",
    }));
    vi.mocked(overtimeService.getTeamPending).mockImplementation(async () => pending as never);
    vi.mocked(overtimeService.approve).mockImplementation(async (id) => {
      pending = pending.filter((item) => item.id !== id);
      return {} as never;
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("bulk approves only the people ticked after one of them was approved alone", async () => {
    vi.mocked(overtimeService.bulkApprove).mockResolvedValue({
      approved_count: 1,
      failed_ids: [],
      total_requested: 1,
    } as never);
    show();
    await tick("Ann");
    await tick("Ben");
    fireEvent.click(within(await row("Ann")).getByRole("button", { name: /^Approve/ }));
    await waitFor(() => expect(within(screen.getByRole("table")).queryByText("Ann")).toBeNull());

    fireEvent.click(bulkButton("Approve"));

    await waitFor(() => expect(overtimeService.bulkApprove).toHaveBeenCalledWith([12]));
  });

  it("drops the selection when the month changes, also after coming back", async () => {
    show();
    const pickMonth = async (index: number, date_from: string, date_to: string) => {
      fireEvent.keyDown(screen.getByRole("combobox", { name: "Filter by month" }), {
        key: "ArrowDown",
      });
      const name = new Date(2026, index, 1).toLocaleDateString(undefined, {
        year: "numeric",
        month: "long",
      });
      fireEvent.click(await screen.findByRole("option", { name }));
      await waitFor(() =>
        expect(overtimeService.getTeamPending).toHaveBeenLastCalledWith({ date_from, date_to })
      );
      return within(await row("Ann")).getByRole("checkbox");
    };
    await tick("Ann");
    expect(await pickMonth(10, "2026-11-01", "2026-11-30")).not.toBeChecked();
    expect(await pickMonth(11, "2026-12-01", "2026-12-31")).not.toBeChecked();
  });

  it("keeps the ticks when a bulk approve fails", async () => {
    vi.mocked(overtimeService.bulkApprove).mockRejectedValue(new Error("down"));
    show();
    await tick("Ben");
    fireEvent.click(bulkButton("Approve"));
    await waitFor(() => expect(overtimeService.bulkApprove).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(within(await row("Ben")).getByRole("checkbox")).toBeChecked();
  });

  it("keeps the reject dialog and the typed reason until the server accepts", async () => {
    vi.mocked(overtimeService.reject).mockRejectedValueOnce(new Error("down"));
    show();
    fireEvent.click(within(await row("Ben")).getByRole("button", { name: /^Reject/ }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Rejection reason"), {
      target: { value: "wrong client" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Reject" }));
    await waitFor(() => expect(overtimeService.reject).toHaveBeenCalledWith(12, "wrong client"));
    await waitFor(() =>
      expect(
        within(screen.getByRole("dialog")).getByRole("button", { name: "Reject" })
      ).toBeEnabled()
    );
    expect(screen.getByLabelText("Rejection reason")).toHaveValue("wrong client");

    vi.mocked(overtimeService.reject).mockResolvedValueOnce({} as never);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Reject" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("does not carry a typed reason over to another request", async () => {
    show();
    fireEvent.click(within(await row("Ben")).getByRole("button", { name: /^Reject/ }));
    fireEvent.change(await screen.findByLabelText("Rejection reason"), {
      target: { value: "for Ben only" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(within(await row("Cid")).getByRole("button", { name: /^Reject/ }));
    expect(await screen.findByLabelText("Rejection reason")).toHaveValue("");
  });
});

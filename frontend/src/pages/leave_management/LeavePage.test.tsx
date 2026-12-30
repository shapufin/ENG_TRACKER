import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { leaveService } from "@/services/leaveService";
import { LeavePage } from "./LeavePage";

const viewer = vi.hoisted(() => ({ user: { id: 1 } as { id: number; is_staff?: boolean } }));

vi.mock("@/context/AuthContext", () => ({ useAuth: () => viewer }));
vi.mock("@/context/PermissionContext", () => ({
  usePermissions: () => ({
    isAdmin: Boolean(viewer.user.is_staff),
    isSuperuser: false,
    isHR: false,
    isTeamLeader: false,
  }),
}));
vi.mock("@/services/leaveService", () => ({
  leaveService: {
    getAllRequests: vi.fn(),
    getBalances: vi.fn().mockResolvedValue([]),
    getSettings: vi.fn(),
    createRequest: vi.fn(),
    updateRequest: vi.fn(),
    deleteRequest: vi.fn(),
    approve: vi.fn(),
    reject: vi.fn(),
  },
}));
vi.mock("@/components/ui/DatePicker", () => ({
  DatePicker: ({
    id,
    value,
    onChange,
  }: {
    id: string;
    value: string;
    onChange: (value: string) => void;
  }) => <input id={id} value={value} onChange={(event) => onChange(event.target.value)} />,
}));

const request = (id: number, start_date: string, status = "approved") => ({
  id,
  user: 1,
  user_name: "Ann",
  request_type: "vacation",
  request_type_display: "Vacation",
  start_date,
  end_date: "2026-12-31",
  days_requested: 1,
  status,
});

const show = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <LeavePage />
      </MemoryRouter>
    </QueryClientProvider>
  );

describe("LeavePage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    viewer.user = { id: 1 };
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-15T09:00:00Z"));
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
    vi.mocked(leaveService.getAllRequests).mockResolvedValue([
      request(1, "2026-12-15"),
      request(2, "2026-12-16"),
      request(3, "2026-12-10", "pending"),
    ] as never);
    vi.mocked(leaveService.getSettings).mockResolvedValue({
      carry_over_applied_year: 2026,
    } as never);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("offers no edit or delete on the viewer's approved leave that has started", async () => {
    show();
    expect(await screen.findByRole("button", { name: "Edit request 2" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete request 2" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit request 3" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit request 1" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete request 1" })).toBeNull();
  });

  it("keeps both actions for an administrator", async () => {
    viewer.user = { id: 1, is_staff: true };
    show();
    expect(await screen.findByRole("button", { name: "Edit request 1" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete request 1" })).toBeInTheDocument();
  });

  it.each([{ id: 1 }, { id: 1, is_staff: true }])(
    "offers no edit on pending or rejected leave in a closed year (%o)",
    async (user) => {
      viewer.user = user;
      vi.mocked(leaveService.getAllRequests).mockResolvedValue([
        request(2, "2026-12-16"),
        request(4, "2025-12-10", "pending"),
        request(5, "2025-12-11", "rejected"),
      ] as never);
      show();
      await screen.findByRole("button", { name: "Edit request 2" });
      await waitFor(() =>
        expect(screen.queryByRole("button", { name: "Edit request 4" })).toBeNull()
      );
      expect(screen.queryByRole("button", { name: "Edit request 5" })).toBeNull();
      expect(screen.getByRole("button", { name: "Delete request 4" })).toBeInTheDocument();
    }
  );

  const submit = async (type: string) => {
    show();
    await screen.findByRole("button", { name: "Edit request 2" });
    fireEvent.click(screen.getByRole("button", { name: "New Request" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: type }));
    fireEvent.change(within(dialog).getByLabelText("Start date"), {
      target: { value: "2025-12-29" },
    });
    fireEvent.change(within(dialog).getByLabelText("End date"), {
      target: { value: "2025-12-30" },
    });
    fireEvent.submit(dialog.querySelector("form")!);
  };

  it("refuses leave in a closed year before sending it", async () => {
    await submit("Sick Leave");
    expect(await screen.findByText(/Year 2025 is closed/)).toBeInTheDocument();
    expect(leaveService.createRequest).not.toHaveBeenCalled();
  });

  it("lets an administrator record sick leave in a closed year", async () => {
    viewer.user = { id: 1, is_staff: true };
    vi.mocked(leaveService.createRequest).mockResolvedValue({} as never);
    await submit("Sick Leave");
    await waitFor(() => expect(leaveService.createRequest).toHaveBeenCalled());
  });
});

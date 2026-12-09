import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TicketKPITeamManagementPage } from "./TicketKPITeamManagementPage";
import { ticketKPIService } from "../services/ticketKPIService";
import { toast } from "sonner";
import { generateMonthOptions } from "@/lib/monthOptions";

const scrollIntoView = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollIntoView");

vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ user: { id: 1 } }) }));
const perms = vi.hoisted(() => ({
  value: { isTeamLeader: true, isAdmin: false, isHR: false },
}));
vi.mock("@/context/PermissionContext", () => ({
  usePermissions: () => perms.value,
}));

vi.mock("../services/ticketKPIService", () => ({
  ticketKPIService: {
    getTeamBatches: vi.fn(),
    deleteTeamBatch: vi.fn(),
    bulkReviewBatches: vi.fn(),
    reviewBatch: vi.fn(),
    unreviewBatch: vi.fn(),
    getLinks: vi.fn().mockResolvedValue([]),
    listStandbyLinks: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));

const BATCHES = [
  {
    id: 1,
    user: 10,
    username: "alice",
    month: "2026-03-01",
    profile: 1,
    profile_name: "P",
    record_count: 5,
    is_overridden: false,
    is_reviewed: false,
    created_at: "2026-04-01T00:00:00Z",
  },
  {
    id: 2,
    user: 11,
    username: "bob",
    month: "2026-03-01",
    profile: 1,
    profile_name: "P",
    record_count: 3,
    is_overridden: false,
    is_reviewed: false,
    created_at: "2026-04-01T00:00:00Z",
  },
];

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter>{children}</MemoryRouter>
  </QueryClientProvider>
);

describe("TicketKPITeamManagementPage — bulk review", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    perms.value = { isTeamLeader: true, isAdmin: false, isHR: false };
    vi.mocked(ticketKPIService.getTeamBatches).mockResolvedValue(BATCHES as any);
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: vi.fn(),
    });
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
        unobserve() {}
      }
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (scrollIntoView) {
      Object.defineProperty(HTMLElement.prototype, "scrollIntoView", scrollIntoView);
    } else {
      Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
    }
  });

  it("names the importer only on a batch a leader imported for the member", async () => {
    vi.mocked(ticketKPIService.getTeamBatches).mockResolvedValue([
      { ...BATCHES[0], uploaded_by_username: "lead_lm" },
      BATCHES[1],
    ] as any);
    render(<TicketKPITeamManagementPage />, { wrapper });
    await screen.findByText("alice");
    expect(screen.getAllByText("by lead_lm")).toHaveLength(1);
  });

  it("shows the Review Selected action only once a row is checked", async () => {
    render(<TicketKPITeamManagementPage />, { wrapper });
    await screen.findByText("alice");
    expect(screen.queryByText("Review Selected")).not.toBeInTheDocument();

    // DataTable's built-in row checkbox uses a generic "Select row" label
    // (not per-user) — the first one corresponds to alice's row (rendered
    // first in BATCHES).
    fireEvent.click(screen.getAllByLabelText("Select row")[0]);
    expect(screen.getByText("Review Selected")).toBeInTheDocument();
    // BulkActionBar (shared component, CLAUDE.md-required) renders the count
    // via AnimatedNumber in its own badge, separate from the "upload
    // selected" text node — not one concatenated string.
    expect(screen.getByLabelText("1 selected")).toBeInTheDocument();
    expect(screen.getByText("import selected")).toBeInTheDocument();
  });

  it("bulk-reviews every checked batch and clears selection on success", async () => {
    vi.mocked(ticketKPIService.bulkReviewBatches).mockResolvedValue({
      data: { reviewed: [1, 2], skipped: [] },
    } as any);

    render(<TicketKPITeamManagementPage />, { wrapper });
    await screen.findByText("alice");

    fireEvent.click(screen.getByLabelText("Select all rows on this page"));
    await act(async () => {
      fireEvent.click(screen.getByText("Review Selected"));
    });

    expect(ticketKPIService.bulkReviewBatches).toHaveBeenCalledWith([1, 2]);
    expect(toast.success).toHaveBeenCalledWith("Reviewed 2 import(s).");
    // Selection is cleared from the mutation's onSuccess, which react-query delivers on its
    // own scheduler tick — not necessarily inside the act() above under load.
    await waitFor(() => expect(screen.queryByText("Review Selected")).not.toBeInTheDocument());
  });

  it("reviews one batch from its row and takes a review of your own back", async () => {
    vi.mocked(ticketKPIService.getTeamBatches).mockResolvedValue([
      BATCHES[0],
      { ...BATCHES[1], is_reviewed: true, reviewed_by: 1, reviewed_by_username: "me" },
    ] as any);
    vi.mocked(ticketKPIService.reviewBatch).mockResolvedValue({ data: {} } as any);
    vi.mocked(ticketKPIService.unreviewBatch).mockResolvedValue({ data: {} } as any);

    render(<TicketKPITeamManagementPage />, { wrapper });
    await screen.findByText("alice");

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Review upload for alice" }));
    });
    expect(ticketKPIService.reviewBatch).toHaveBeenCalledWith(1);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Undo review for bob" }));
    });
    expect(ticketKPIService.unreviewBatch).toHaveBeenCalledWith(2);
  });

  it("opens for an admin who leads no team, and for nobody else without a role", async () => {
    perms.value = { isTeamLeader: false, isAdmin: true, isHR: false };
    render(<TicketKPITeamManagementPage />, { wrapper });
    await screen.findByText("alice");
    expect(screen.queryByText("You do not have team leader permissions.")).toBeNull();
  });

  it("still refuses a user who is neither a leader nor an admin", () => {
    perms.value = { isTeamLeader: false, isAdmin: false, isHR: true };
    render(<TicketKPITeamManagementPage />, { wrapper });
    expect(screen.getByText("You do not have team leader permissions.")).toBeInTheDocument();
    expect(ticketKPIService.getTeamBatches).not.toHaveBeenCalled();
  });

  it("offers no way back for a review somebody else made", async () => {
    vi.mocked(ticketKPIService.getTeamBatches).mockResolvedValue([
      { ...BATCHES[1], is_reviewed: true, reviewed_by: 99, reviewed_by_username: "admin" },
    ] as any);
    render(<TicketKPITeamManagementPage />, { wrapper });
    await screen.findByText("bob");
    expect(screen.queryByRole("button", { name: "Undo review for bob" })).toBeNull();
  });

  it("clears selection on filter changes and bulk-reviews only newly selected rows", async () => {
    vi.mocked(ticketKPIService.getTeamBatches).mockResolvedValue([
      BATCHES[0],
      { ...BATCHES[1], is_reviewed: true, reviewed_by: 99 },
    ] as any);
    vi.mocked(ticketKPIService.bulkReviewBatches).mockResolvedValue({
      data: { reviewed: [1], skipped: [] },
    } as any);
    render(<TicketKPITeamManagementPage />, { wrapper });
    await screen.findByText("bob");

    fireEvent.click(screen.getByLabelText("Select all rows on this page"));
    const status = screen.getByRole("combobox", { name: "Review status" });
    fireEvent.keyDown(status, { key: "Enter" });
    fireEvent.click(await screen.findByRole("option", { name: "Not reviewed" }));
    expect(screen.queryByText("bob")).not.toBeInTheDocument();
    expect(screen.queryByText("Review Selected")).not.toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("Select row"));
    const search = screen.getByRole("searchbox", { name: "Search team member" });
    fireEvent.change(search, { target: { value: "bob" } });
    expect(screen.queryByText("Review Selected")).not.toBeInTheDocument();
    fireEvent.change(search, { target: { value: "" } });
    fireEvent.click(screen.getByLabelText("Select row"));
    fireEvent.click(screen.getByRole("button", { name: "Review Selected" }));
    await waitFor(() => expect(ticketKPIService.bulkReviewBatches).toHaveBeenCalledWith([1]));
  });

  it("can return to All months after narrowing the month", async () => {
    render(<TicketKPITeamManagementPage />, { wrapper });
    await screen.findByText("alice");
    fireEvent.click(screen.getByLabelText("Select all rows on this page"));

    const month = screen.getByRole("combobox", { name: "Month" });
    fireEvent.keyDown(month, { key: "Enter" });
    fireEvent.click((await screen.findAllByRole("option"))[1]);
    await waitFor(() =>
      expect(ticketKPIService.getTeamBatches).toHaveBeenLastCalledWith(generateMonthOptions(1)[0])
    );
    expect(screen.queryByText("Review Selected")).not.toBeInTheDocument();

    fireEvent.keyDown(month, { key: "Enter" });
    fireEvent.click(await screen.findByRole("option", { name: "All months" }));
    expect(month).toHaveTextContent("All months");
    await waitFor(() =>
      expect(ticketKPIService.getTeamBatches).toHaveBeenLastCalledWith(undefined)
    );
  });

  it.each([
    ["reviewBatch", "Review upload for alice", "This upload is already reviewed."],
    ["unreviewBatch", "Undo review for bob", "This upload is not reviewed."],
    ["bulkReviewBatches", "Review Selected", "Bulk review was refused."],
  ] as const)("shows the backend error from %s", async (mutation, action, error) => {
    vi.mocked(ticketKPIService.getTeamBatches).mockResolvedValue([
      BATCHES[0],
      { ...BATCHES[1], is_reviewed: true, reviewed_by: 1 },
    ] as any);
    vi.mocked(ticketKPIService[mutation]).mockRejectedValueOnce({ response: { data: { error } } });
    render(<TicketKPITeamManagementPage />, { wrapper });
    await screen.findByText("alice");
    if (mutation === "bulkReviewBatches") {
      fireEvent.click(screen.getByLabelText("Select all rows on this page"));
    }
    fireEvent.click(screen.getByRole("button", { name: action }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(error));
  });

  it("warns with the skip reason when a batch could not be reviewed", async () => {
    vi.mocked(ticketKPIService.bulkReviewBatches).mockResolvedValue({
      data: { reviewed: [1], skipped: [{ batch_id: 2, reason: "Batch not found." }] },
    } as any);

    render(<TicketKPITeamManagementPage />, { wrapper });
    await screen.findByText("alice");

    fireEvent.click(screen.getByLabelText("Select all rows on this page"));
    await act(async () => {
      fireEvent.click(screen.getByText("Review Selected"));
    });

    expect(toast.warning).toHaveBeenCalledWith(
      "Reviewed 1 import(s); skipped 1 (Batch not found.)."
    );
  });
});

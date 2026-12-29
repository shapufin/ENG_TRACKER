import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MemberTicketRecordsTable } from "./MemberTicketRecordsTable";
import { ticketKPIService } from "../services/ticketKPIService";
import { downloadBlobResponse } from "@/lib/download";

const viewer = vi.hoisted(() => ({
  user: { id: 1 } as { id: number; is_staff?: boolean },
  permissions: { isProjectManager: false, isTeamLeader: false, isHR: false },
  squad: [] as { id: number; name: string }[],
}));

vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ user: viewer.user }) }));
vi.mock("@/context/PermissionContext", () => ({ usePermissions: () => viewer.permissions }));
vi.mock("../pages/hooks/useMemberIdentity", () => ({
  useMemberIdentity: () => ({ squadMembers: viewer.squad }),
}));
vi.mock("../services/ticketKPIService", () => ({
  ticketKPIService: { getTickets: vi.fn(), exportTickets: vi.fn() },
}));
vi.mock("@/lib/download", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/download")>()),
  downloadBlobResponse: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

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

const writeText = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  viewer.user = { id: 1 };
  viewer.permissions = { isProjectManager: false, isTeamLeader: false, isHR: false };
  viewer.squad = [];
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  writeText.mockResolvedValue(undefined);
  vi.mocked(ticketKPIService.getTickets).mockResolvedValue({
    count: 60,
    page: 1,
    page_size: 25,
    total_pages: 3,
    results: [{ id: 1, ticket_id: "INC-42", title: "VPN down", raw_data: {} }],
    available_fields: ["queue"],
    filter_options: { status: [], priority: [], category: [], assignee: [], requester: [] },
  } as never);
});

const renderTable = (userId = 1) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemberTicketRecordsTable month="2026-10-01" userId={userId} />
    </QueryClientProvider>
  );

const lastRequest = () => vi.mocked(ticketKPIService.getTickets).mock.lastCall![0];
const exportButton = () => screen.queryByRole("button", { name: "Export rows" });

describe("MemberTicketRecordsTable sorting", () => {
  it("sorts on the server, cycles direction and returns to page 1", async () => {
    renderTable();
    await screen.findByText("INC-42");
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    await waitFor(() => expect(lastRequest().page).toBe(2));

    const sortTitle = () => fireEvent.click(screen.getByRole("button", { name: "Sort by Title" }));
    const header = () => screen.getByRole("columnheader", { name: /Title/ });
    sortTitle();
    await waitFor(() => expect(lastRequest()).toMatchObject({ ordering: "title", page: 1 }));
    expect(header()).toHaveAttribute("aria-sort", "ascending");
    sortTitle();
    await waitFor(() => expect(lastRequest().ordering).toBe("-title"));
    expect(header()).toHaveAttribute("aria-sort", "descending");
    sortTitle();
    expect(header()).toHaveAttribute("aria-sort", "none");
  });

  it("leaves uploaded columns unsortable", async () => {
    renderTable();
    await screen.findByText("INC-42");
    expect(screen.queryByRole("button", { name: /Sort by queue/i })).not.toBeInTheDocument();
  });
});

describe("MemberTicketRecordsTable export", () => {
  it("downloads the rows for the current period and ordering", async () => {
    const blob = new Blob(["a,b"]);
    vi.mocked(ticketKPIService.exportTickets).mockResolvedValue(blob);
    renderTable();
    await screen.findByText("INC-42");
    fireEvent.click(screen.getByRole("button", { name: "Sort by Title" }));
    fireEvent.click(exportButton()!);
    await waitFor(() =>
      expect(downloadBlobResponse).toHaveBeenCalledWith(blob, "tickets-2026-10.csv")
    );
    expect(ticketKPIService.exportTickets).toHaveBeenCalledWith({
      month: "2026-10-01",
      year: undefined,
      user_id: 1,
      filters: {},
      ordering: "title",
    });
  });

  it("shows an error toast when the export fails", async () => {
    vi.mocked(ticketKPIService.exportTickets).mockRejectedValue({ response: { status: 403 } });
    renderTable();
    await screen.findByText("INC-42");
    fireEvent.click(exportButton()!);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Could not export tickets"));
    expect(downloadBlobResponse).not.toHaveBeenCalled();
  });

  it("is hidden from a Project Manager looking at another person", async () => {
    viewer.permissions.isProjectManager = true;
    renderTable(2);
    await screen.findByText("INC-42");
    expect(exportButton()).not.toBeInTheDocument();
  });

  it.each([
    ["their own tickets", 1, false],
    ["a member of their own team", 2, true],
  ])("stays for a Project Manager reading %s", async (_case, userId, leads) => {
    viewer.permissions = { isProjectManager: true, isTeamLeader: leads, isHR: false };
    viewer.squad = leads ? [{ id: 2, name: "Member" }] : [];
    renderTable(userId);
    await screen.findByText("INC-42");
    expect(exportButton()).toBeInTheDocument();
  });
});

describe("MemberTicketRecordsTable copy ID", () => {
  it("copies the ticket ID and confirms it", async () => {
    renderTable();
    fireEvent.click(await screen.findByRole("button", { name: "Copy ticket ID INC-42" }));
    expect(writeText).toHaveBeenCalledWith("INC-42");
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Copied INC-42"));
  });

  it("reports a refused clipboard", async () => {
    writeText.mockRejectedValue(new Error("denied"));
    renderTable();
    fireEvent.click(await screen.findByRole("button", { name: "Copy ticket ID INC-42" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Could not copy the ticket ID"));
  });
});

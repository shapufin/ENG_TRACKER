import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { toast } from "sonner";
import { describe, expect, it, vi } from "vitest";
import { meetingsService } from "../../services/meetingsService";
import { SquadHistory } from "./SquadHistory";

const navigate = vi.hoisted(() => vi.fn());
vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router-dom")>()),
  useNavigate: () => navigate,
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: 1 } }) }));
vi.mock("@/context/PermissionContext", () => ({
  usePermissions: () => ({ isAdmin: false, isSuperuser: false }),
}));
vi.mock("../records/useRecordActions", () => ({
  useRecordActions: () => ({ view: vi.fn(), dialogs: null }),
}));
vi.mock("../records/recordKinds", () => ({
  RECORD_CONFIGS: [
    {
      key: "meetings",
      fetch: () =>
        Promise.resolve([
          { id: 3, team_name: "Network", organizer: 1, finalised_at: "x", shared_at: null },
          { id: 4, team_name: "Cloud", organizer: 1, finalised_at: "x", shared_at: "x" },
        ]),
    },
  ],
}));
vi.mock("../../services/meetingsService", () => ({
  meetingsService: { squadMeetings: vi.fn(), overview: vi.fn() },
}));

const row = (id: number, leader: number, name: string, attended: boolean) => ({
  source: "meeting" as const,
  id,
  date: "2026-12-01",
  leader,
  leader_name: name,
  status: "held" as const,
  attendance: [{ user: 9, user_name: "Sam", role: "member", attended, absence_reason: "" }],
  shared_summary: "",
  action_items: "",
  cancel_reason: "",
});

describe("SquadHistory", () => {
  it("test_same_day_leaders_have_distinct_names", async () => {
    vi.mocked(meetingsService.squadMeetings).mockResolvedValue({
      count: 4,
      results: [
        row(1, 10, "Ana Lead", true),
        row(2, 11, "Ben Lead", false),
        row(3, 12, "Cara Lead", true),
        row(4, 12, "Cara Lead", true),
      ],
    } as never);
    vi.mocked(meetingsService.overview).mockResolvedValue({ meetings: {} } as never);
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <SquadHistory leaderId={null} year={2026} evidence={[]} />
        </MemoryRouter>
      </QueryClientProvider>
    );
    const open = "Open squad meeting of 01/12/2026, ";
    expect(
      await screen.findByRole("button", { name: `${open}Ana Lead` })
    ).toHaveAccessibleDescription("1 of 1 present");
    expect(screen.getByRole("button", { name: `${open}Ben Lead` })).toHaveAccessibleDescription(
      "0 of 1 present"
    );
    expect(
      await screen.findByRole("button", { name: `${open}Cara Lead (Network)` })
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: `${open}Cara Lead (Cloud)` })).toBeInTheDocument();
  });
});

describe("SquadHistory, delivery to the squad", () => {
  it("marks the author's released report that the squad does not have", async () => {
    vi.mocked(meetingsService.squadMeetings).mockResolvedValue({
      count: 2,
      results: [row(3, 1, "Me", true), row(4, 1, "Me", true)],
    } as never);
    vi.mocked(meetingsService.overview).mockResolvedValue({ meetings: {} } as never);
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <SquadHistory leaderId={1} year={2026} evidence={[]} />
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(await screen.findAllByText("Not shared with your squad")).toHaveLength(1);
  });
});

describe("SquadHistory, a reader's meeting", () => {
  it("never opens the author's editor when the meeting cannot be looked up", async () => {
    navigate.mockClear();
    vi.mocked(meetingsService.squadMeetings).mockResolvedValue({
      count: 1,
      results: [row(77, 10, "Ana Lead", true)],
    } as never);
    vi.mocked(meetingsService.overview).mockResolvedValue({ meetings: {} } as never);
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <SquadHistory leaderId={null} year={2026} evidence={[]} />
        </MemoryRouter>
      </QueryClientProvider>
    );
    fireEvent.click(await screen.findByRole("button", { name: /open squad meeting/i }));
    expect(navigate).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith("Could not open this meeting. Please try again.");
  });
});

describe("SquadHistory, row states", () => {
  it("keeps one badge per row and says the deadline and the owed share as text", async () => {
    vi.mocked(meetingsService.squadMeetings).mockResolvedValue({
      count: 1,
      results: [row(3, 1, "Me", true)],
    } as never);
    vi.mocked(meetingsService.overview).mockResolvedValue({
      meetings: {
        "3": {
          minutes_due_at: "2026-12-02T09:00:00Z",
          first_shared_at: null,
          finalised_at: "2026-12-02T08:00:00Z",
        },
      },
    } as never);
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <SquadHistory leaderId={1} year={2026} evidence={[]} />
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect((await screen.findByText("On time")).className).not.toContain("border");
    expect(screen.getByText("Not shared with your squad").className).not.toContain("border");
    expect(screen.getAllByRole("status")).toHaveLength(1);
  });
});

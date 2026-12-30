import { render, screen, fireEvent, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";
import { createQueryClient } from "@/context/QueryContext";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sharedMinutes } from "@/components/meetings/testMinutes";
import { MyRecordsPage } from "./MyRecordsPage";
import { getMyRecords } from "../services/myRecordsService";
import type { MyRecords } from "../types/myRecords";

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
vi.mock("../services/myRecordsService", () => ({ getMyRecords: vi.fn() }));
const get = vi.mocked(getMyRecords);

const FULL: MyRecords = {
  next_one_on_one: null,
  one_on_ones: [
    { id: 1, occurred_on: "2026-01-10", with_name: "Tina", summary: "Older chat" },
    { id: 2, occurred_on: "2026-03-10", with_name: "Tina", summary: "Newer chat" },
  ],
  pips: [
    {
      id: 1,
      status: "active",
      start_date: "2026-02-01",
      closed_on: null,
      shared_notes: "Weekly sync",
    },
  ],
  epr_cycles: [
    {
      id: 2,
      year: 2026,
      goal_setting_completed_at: "2026-01-15",
      mid_year_completed_at: null,
      final_review_completed_at: null,
      goals: [{ id: 1, description: "Improve testing" }],
      stage_summaries: [{ stage: "goal_setting", summary: "Goals agreed: testing + delivery." }],
    },
    {
      id: 1,
      year: 2025,
      goal_setting_completed_at: null,
      mid_year_completed_at: null,
      final_review_completed_at: null,
      goals: [],
      stage_summaries: [],
    },
  ],
};

const renderPage = (client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) =>
  render(
    <QueryClientProvider client={client}>
      <MyRecordsPage />
    </QueryClientProvider>
  );

const openTab = (name: RegExp | string) =>
  fireEvent.mouseDown(screen.getByRole("tab", { name }), { button: 0 });

describe("MyRecordsPage", () => {
  // Braces: a returned mock would be called as the cleanup of the test.
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("explains a 403 as no access: no Retry and no error toast", async () => {
    get.mockRejectedValue({ response: { status: 403 } });
    renderPage(createQueryClient());
    expect(await screen.findByText("You do not have access to this")).toBeInTheDocument();
    expect(screen.getByText("Your role has no personal records here.")).toBeInTheDocument();
    expect(screen.queryByText("Could not load your records")).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("shows a growth summary hero from the shared data only", async () => {
    get.mockResolvedValue(FULL);
    renderPage();
    const hero = await screen.findByRole("region", { name: "Growth summary" });
    expect(within(hero).getByText("2026")).toBeInTheDocument(); // active cycle
    expect(within(hero).getByText("1 of 6")).toBeInTheDocument(); // milestones
    expect(within(hero).getByText("2")).toBeInTheDocument(); // 1-on-1s
    expect(within(hero).getByText("Improvement plan active")).toBeInTheDocument();
    // One strip, two across on a phone, not four separate tiles.
    expect(hero.firstElementChild).toHaveClass("grid-cols-2", "divide-x");
  });

  it("renders the review tab with EPR step states, goals and TL summaries", async () => {
    get.mockResolvedValue(FULL);
    renderPage();
    expect(await screen.findByText("Improve testing")).toBeInTheDocument();
    const steps = within(screen.getByRole("list", { name: "2026 review progress" })).getAllByRole(
      "listitem"
    );
    expect(steps[0]).toHaveTextContent("Completed 15/01/2026");
    expect(steps[1]).toHaveAttribute("aria-current", "step");
    expect(steps[1]).toHaveTextContent("In progress");
    expect(steps[2]).toHaveTextContent("Not started");
    expect(steps[2]).not.toHaveAttribute("aria-current");
    expect(screen.getByText("Goals agreed: testing + delivery.")).toBeInTheDocument();
  });

  it("switches review year with the year selector", async () => {
    get.mockResolvedValue(FULL);
    renderPage();
    await screen.findByText("Improve testing");
    const group = screen.getByRole("group", { name: "Review year" });
    expect(within(group).getByRole("button", { name: "2026" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    fireEvent.click(within(group).getByRole("button", { name: "2025" }));
    expect(screen.getByRole("list", { name: "2025 review progress" })).toBeInTheDocument();
    expect(screen.queryByText("Improve testing")).not.toBeInTheDocument();
    expect(screen.getByText("No goals have been shared yet.")).toBeInTheDocument();
  });

  it("lists 1-on-1s newest first and filters them by keyword", async () => {
    get.mockResolvedValue(FULL);
    renderPage();
    await screen.findByText("Improve testing");
    openTab(/1-on-1/i);
    const summaries = (await screen.findAllByText(/chat$/)).map((n) => n.textContent);
    expect(summaries).toEqual(["Newer chat", "Older chat"]);
    fireEvent.change(screen.getByRole("searchbox", { name: "Search 1-on-1s" }), {
      target: { value: "older" },
    });
    expect(screen.getByText("Older chat")).toBeInTheDocument();
    expect(screen.queryByText("Newer chat")).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search 1-on-1s" }), {
      target: { value: "zzz" },
    });
    expect(screen.getByText("No 1-on-1s match")).toBeInTheDocument();
  });

  it("shows the parts of new minutes with a PDF, and the text of old ones", async () => {
    const [old, recent] = FULL.one_on_ones;
    get.mockResolvedValue({
      ...FULL,
      one_on_ones: [
        { ...old, minutes: null },
        { ...recent, minutes: sharedMinutes() },
      ],
    });
    renderPage();
    await screen.findByRole("tab", { name: "1-on-1 feedback" });
    openTab("1-on-1 feedback");
    const [first, second] = screen
      .getAllByRole("listitem")
      .filter((item) => within(item).queryByText(/with Tina/));
    expect(
      within(first).getByRole("heading", { name: "Workload & EPR", level: 4 })
    ).toBeInTheDocument();
    // Several meetings have the same parts, so the date is the heading above them.
    expect(within(first).getByRole("heading", { level: 3 })).toHaveTextContent(
      /\d{2}\/\d{2}\/\d{4}/
    );
    expect(first).not.toHaveTextContent("Newer chat");
    expect(within(first).getByRole("button", { name: /PDF/ })).toBeEnabled();
    expect(second).toHaveTextContent("Older chat");
    expect(within(second).queryByRole("button", { name: /PDF/ })).not.toBeInTheDocument();
    // The search still looks at the words of the minutes.
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "newer" } });
    expect(screen.getByRole("heading", { name: "Workload & EPR" })).toBeInTheDocument();
    expect(screen.queryByText("Older chat")).not.toBeInTheDocument();
  });

  it("shows the coaching tab only when a plan exists", async () => {
    get.mockResolvedValue(FULL);
    const { unmount } = renderPage();
    await screen.findByText("Improve testing");
    openTab(/coaching/i);
    expect(await screen.findByText("Weekly sync")).toBeInTheDocument();
    expect(screen.getByText("In progress since 01/02/2026")).toBeInTheDocument();
    unmount();

    get.mockResolvedValue({ ...FULL, pips: [] });
    renderPage();
    await screen.findByText("Improve testing");
    expect(screen.queryByRole("tab", { name: /coaching/i })).not.toBeInTheDocument();
    expect(screen.getByText("No active plan")).toBeInTheDocument();
  });

  it("shows closed/completed wording and per-section empty state", async () => {
    get.mockResolvedValue({
      next_one_on_one: null,
      one_on_ones: [],
      epr_cycles: [],
      pips: [
        {
          id: 1,
          status: "completed",
          start_date: "2026-01-01",
          closed_on: "2026-03-01",
          shared_notes: "",
        },
        {
          id: 2,
          status: "cancelled",
          start_date: "2026-01-01",
          closed_on: "2026-02-01",
          shared_notes: "",
        },
      ],
    });
    renderPage();
    await screen.findByRole("tab", { name: /coaching/i });
    openTab(/coaching/i);
    expect(await screen.findByText("Completed 01/03/2026")).toBeInTheDocument();
    expect(screen.getByText("Closed 01/02/2026")).toBeInTheDocument();
    openTab(/1-on-1/i);
    expect(
      await screen.findByText("Summaries your Line Manager shares will appear here.")
    ).toBeInTheDocument();
  });

  it("shows a single empty state when everything is empty", async () => {
    get.mockResolvedValue({ next_one_on_one: null, one_on_ones: [], pips: [], epr_cycles: [] });
    renderPage();
    expect(await screen.findByText("Nothing shared yet")).toBeInTheDocument();
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
  });

  it("shows the next 1-on-1 date when only a schedule exists", async () => {
    get.mockResolvedValue({
      next_one_on_one: {
        with_name: "Tina",
        next_due_on: "2026-11-18",
        cadence_display: "Weekly (Wednesday)",
      },
      one_on_ones: [],
      pips: [],
      epr_cycles: [],
    });
    renderPage();
    fireEvent.mouseDown(await screen.findByRole("tab", { name: /1-on-1 feedback/i }), {
      button: 0,
    });
    const note = await screen.findByTestId("next-one-on-one");
    expect(note).toHaveTextContent("Your next 1-on-1 with Tina is on 18/11/2026");
    expect(note).toHaveTextContent("Weekly (Wednesday)");
    expect(screen.queryByText("Nothing shared yet")).not.toBeInTheDocument();
  });

  it("shows a loading state, then an error with retry", async () => {
    get.mockRejectedValueOnce(new Error("boom"));
    renderPage();
    expect(screen.getByText("Loading your records...")).toBeInTheDocument();
    expect(await screen.findByText("Could not load your records")).toBeInTheDocument();
    get.mockResolvedValue(FULL);
    fireEvent.click(screen.getByRole("button", { name: /retry|try again/i }));
    expect(await screen.findByText("Improve testing")).toBeInTheDocument();
  });

  it("adds squad and Line Manager meeting tabs, newest first", async () => {
    get.mockResolvedValue({
      ...FULL,
      team_meetings: [
        {
          id: 11,
          occurred_on: "2026-04-02",
          with_name: "Tina",
          team_name: "Alpha squad",
          summary: "Squad older",
        },
        {
          id: 12,
          occurred_on: "2026-05-02",
          with_name: "Tina",
          team_name: "Alpha squad",
          summary: "Squad newer",
        },
      ],
      manager_syncs: [
        { id: 21, occurred_on: "2026-03-01", with_name: "Marco", summary: "Manager chat" },
      ],
    });
    renderPage();
    await screen.findByText("Improve testing");

    openTab(/Squad meetings/i);
    const squadSummaries = (await screen.findAllByText(/^Squad (newer|older)$/)).map(
      (n) => n.textContent
    );
    expect(squadSummaries).toEqual(["Squad newer", "Squad older"]);
    expect(screen.getAllByText(/Alpha squad/).length).toBeGreaterThan(0);

    openTab(/Meetings with Line Managers/i);
    expect(await screen.findByText("Manager chat")).toBeInTheDocument();
  });

  it("does not show the single empty state when only a squad meeting exists", async () => {
    get.mockResolvedValue({
      next_one_on_one: null,
      one_on_ones: [],
      pips: [],
      epr_cycles: [],
      team_meetings: [
        {
          id: 11,
          occurred_on: "2026-04-02",
          with_name: "Tina",
          team_name: "Alpha squad",
          summary: "Squad summary",
        },
      ],
      manager_syncs: [],
    });
    renderPage();
    expect(await screen.findByRole("tab", { name: /Squad meetings/i })).toBeInTheDocument();
    expect(screen.queryByText("Nothing shared yet")).not.toBeInTheDocument();
  });
});

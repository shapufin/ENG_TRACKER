import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProgressionCard } from "./ProgressionCard";

const useProgressionMock = vi.fn();

vi.mock("../hooks/useSkillsQueries", () => ({
  useProgression: (...args: unknown[]) => useProgressionMock(...args),
  useSkillLevelLabels: () => ({ data: undefined }),
}));

const payload = {
  leader_id: 1,
  months: ["2026-01-01"],
  today: "2026-06-01",
  summary: { gains: 3, drops: 1, certified: 2, member_count: 3 },
  members: [
    {
      user_id: 10,
      name: "alice",
      username: "alice",
      full_name: "Alice Liddell",
      code: "EMP-0042",
      first_rating_date: "2026-01-05",
      gains: 1,
      drops: 1,
      certified: 0,
      monthly_average: [{ month: "2026-01-01", value: 2 }],
      skills: [],
      events: [
        {
          skill_id: 5,
          name: "Python",
          category: "Backend",
          date: "2026-02-05",
          old_level: 4,
          new_level: 3,
          kind: "drop",
        },
        {
          skill_id: 5,
          name: "Python",
          category: "Backend",
          date: "2026-01-20",
          old_level: 2,
          new_level: 4,
          kind: "gain",
        },
      ],
      baseline_skills: [{ skill_id: 5, name: "Python" }],
    },
    {
      user_id: 11,
      name: "bob",
      username: "bob",
      full_name: "Bob Stone",
      code: null,
      first_rating_date: "2026-01-05",
      gains: 2,
      drops: 0,
      certified: 2,
      monthly_average: [{ month: "2026-01-01", value: 3 }],
      skills: [],
      events: [
        {
          skill_id: 6,
          name: "SQL",
          category: "Data",
          date: "2026-04-01",
          old_level: 2,
          new_level: 3,
          kind: "gain",
        },
        {
          skill_id: 6,
          name: "SQL",
          category: "Data",
          date: "2026-03-01",
          old_level: 1,
          new_level: 2,
          kind: "gain",
        },
      ],
      baseline_skills: [],
    },
    {
      user_id: 12,
      name: "cara",
      username: "cara",
      full_name: "Cara Vance",
      code: null,
      first_rating_date: "2026-01-05",
      gains: 0,
      drops: 0,
      certified: 0,
      monthly_average: [{ month: "2026-01-01", value: 1 }],
      skills: [],
      events: [],
      baseline_skills: [],
    },
  ],
};

const renderCard = () =>
  render(
    <MemoryRouter>
      <ProgressionCard tlId={1} year={2026} />
    </MemoryRouter>
  );

const ok = (data: unknown) => ({ data, isLoading: false, isError: false });

const expandDrawer = () => fireEvent.click(screen.getByRole("button", { name: "Details (3)" }));

describe("ProgressionCard", () => {
  beforeEach(() => {
    useProgressionMock.mockReset();
  });

  it("names its cohort, which differs from the readiness cohort", () => {
    useProgressionMock.mockReturnValue(ok(payload));
    renderCard();
    expect(
      screen.getByText("Progression cohort (includes linked Line Managers)")
    ).toBeInTheDocument();
  });

  it("shows the collapsed summary: active count, top progress, gains, drops and certificates", () => {
    useProgressionMock.mockReturnValue(ok(payload));
    renderCard();
    expect(screen.getByText("2/3 active", { exact: false })).toBeInTheDocument();
    expect(screen.getByText(/Top progress: Bob Stone \(\+2\)/)).toBeInTheDocument();
    expect(screen.getByText("+3 gained", { exact: false })).toBeInTheDocument();
    expect(screen.getByText(/1 dropped/)).toBeInTheDocument();
    expect(screen.getByText(/2 certified in 2026/)).toBeInTheDocument();
  });

  it("toggles the details drawer with aria-expanded and Collapse", () => {
    useProgressionMock.mockReturnValue(ok(payload));
    renderCard();
    const details = screen.getByRole("button", { name: "Details (3)" });
    expect(details).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: /Alice Liddell/ })).not.toBeInTheDocument();
    fireEvent.click(details);
    expect(details).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(screen.getByRole("button", { name: "Collapse" }));
    expect(screen.queryByRole("button", { name: /Alice Liddell/ })).not.toBeInTheDocument();
  });

  it("sorts member rows by gains, highest first", () => {
    useProgressionMock.mockReturnValue(ok(payload));
    renderCard();
    expandDrawer();
    const rows = screen.getAllByRole("button", { name: /@/ });
    expect(rows[0]).toHaveTextContent("Bob Stone");
    expect(rows[1]).toHaveTextContent("Alice Liddell");
    expect(rows[2]).toHaveTextContent("Cara Vance");
  });

  it("filters members with the activity and certified chips", () => {
    useProgressionMock.mockReturnValue(ok(payload));
    renderCard();
    expandDrawer();
    const chips = screen.getByRole("group", { name: "Filter team members" });
    expect(within(chips).getByRole("button", { name: "All (3)" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    fireEvent.click(within(chips).getByRole("button", { name: "With activity (2)" }));
    expect(screen.queryByRole("button", { name: /Cara Vance/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Alice Liddell/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Bob Stone/ })).toBeInTheDocument();
    fireEvent.click(within(chips).getByRole("button", { name: "Certified (1)" }));
    expect(screen.getByRole("button", { name: /Bob Stone/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Alice Liddell/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Cara Vance/ })).not.toBeInTheDocument();
  });

  it("returns focus to the member row when the dialog closes", async () => {
    useProgressionMock.mockReturnValue(ok(payload));
    renderCard();
    expandDrawer();
    const row = screen.getByRole("button", { name: /Alice Liddell/ });
    row.focus();
    fireEvent.click(row);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(() => expect(row).toHaveFocus());
  });

  it("opens the member dialog with history, levels, category and baseline skills", () => {
    useProgressionMock.mockReturnValue(ok(payload));
    renderCard();
    expandDrawer();
    fireEvent.click(screen.getByRole("button", { name: /Alice Liddell/ }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("2026 progression history")).toBeInTheDocument();
    expect(within(dialog).getByText("Backend · Developing → Advanced")).toBeInTheDocument();
    expect(within(dialog).getByText("Backend · Advanced → Proficient")).toBeInTheDocument();
    expect(within(dialog).getByText("2026-01-20")).toBeInTheDocument();
    expect(
      within(dialog).getByText("Baseline skills tracked (since 2026-01-05)")
    ).toBeInTheDocument();
    expect(within(dialog).getByText("Python", { selector: "li" })).toBeInTheDocument();
  });

  it("hides the employee code in the dialog when the server returns null", () => {
    useProgressionMock.mockReturnValue(ok(payload));
    renderCard();
    expandDrawer();
    fireEvent.click(screen.getByRole("button", { name: /Bob Stone/ }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("@bob", { exact: false })).toBeInTheDocument();
    expect(within(dialog).queryByText(/EMP-/)).not.toBeInTheDocument();
  });

  it("shows the employee code in the dialog when the server returns it", () => {
    useProgressionMock.mockReturnValue(ok(payload));
    renderCard();
    expandDrawer();
    fireEvent.click(screen.getByRole("button", { name: /Alice Liddell/ }));
    expect(screen.getByRole("dialog")).toHaveTextContent("@alice · EMP-0042");
  });

  it.each([400, 403])("renders nothing when progression returns %i", (status) => {
    useProgressionMock.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      error: { response: { status } },
    });
    const { container } = renderCard();
    expect(container).toBeEmptyDOMElement();
  });

  it("offers retry for other errors", () => {
    const refetch = vi.fn();
    useProgressionMock.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      error: { response: { status: 500 } },
      refetch,
    });
    renderCard();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("shows a loading state while the request is in flight", () => {
    useProgressionMock.mockReturnValue({ data: undefined, isLoading: true, isError: false });
    renderCard();
    expect(screen.getByText("Loading skill progression")).toHaveAttribute("aria-busy", "true");
  });

  it("says so, instead of showing zeros, when the team has no ratings in the year", () => {
    useProgressionMock.mockReturnValue(
      ok({
        ...payload,
        summary: { gains: 0, drops: 0, certified: 1, member_count: 2 },
        members: payload.members.map((m) => ({
          ...m,
          gains: 0,
          drops: 0,
          events: [],
          baseline_skills: [],
          monthly_average: [],
        })),
      })
    );
    renderCard();
    expect(screen.getByText("No skill ratings recorded in 2026.")).toBeInTheDocument();
    expect(screen.queryByText(/gained/)).not.toBeInTheDocument();
    expect(screen.queryByText(/dropped/)).not.toBeInTheDocument();
  });

  it("keeps the summary when ratings exist but nothing rose or dropped", () => {
    useProgressionMock.mockReturnValue(
      ok({
        ...payload,
        summary: { gains: 0, drops: 0, certified: 1, member_count: 2 },
        members: payload.members.map((m) => ({
          ...m,
          gains: 0,
          drops: 0,
          events: [],
          monthly_average: [{ month: "2026-01", value: 2 }],
        })),
      })
    );
    renderCard();
    expect(screen.queryByText("No skill ratings recorded in 2026.")).not.toBeInTheDocument();
    expect(screen.getByText(/certified in 2026/)).toBeInTheDocument();
  });

  it("says when the team is empty", () => {
    useProgressionMock.mockReturnValue(
      ok({
        ...payload,
        members: [],
        summary: { gains: 0, drops: 0, certified: 0, member_count: 0 },
      })
    );
    renderCard();
    expect(screen.getByText("No team members to show for 2026.")).toBeInTheDocument();
  });
});

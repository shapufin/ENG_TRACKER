import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProgressionCard } from "./ProgressionCard";

const useProgressionMock = vi.fn();

vi.mock("../hooks/useSkillsQueries", () => ({
  useProgression: (...args: unknown[]) => useProgressionMock(...args),
}));

const payload = {
  leader_id: 1,
  months: ["2026-01-01"],
  summary: { gains: 3, drops: 1, certified: 2, member_count: 2 },
  members: [
    {
      user_id: 10,
      name: "alice",
      first_rating_date: "2026-01-01",
      gains: 1,
      drops: 1,
      certified: 0,
      monthly_average: [{ month: "2026-01-01", value: 2 }],
      skills: [{ skill_id: 5, name: "Python", monthly: [{ month: "2026-01-01", level: 2 }] }],
    },
    {
      user_id: 11,
      name: "bob",
      first_rating_date: "2026-01-01",
      gains: 2,
      drops: 0,
      certified: 2,
      monthly_average: [{ month: "2026-01-01", value: 3 }],
      skills: [],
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

describe("ProgressionCard", () => {
  beforeEach(() => {
    useProgressionMock.mockReset();
  });

  it("shows gains and drops as text with the summary count", () => {
    useProgressionMock.mockReturnValue(ok(payload));
    renderCard();
    expect(screen.getByText("3 gained, 1 dropped")).toBeInTheDocument();
    expect(screen.getByText("2 currently certified, dated in 2026")).toBeInTheDocument();
  });

  it("sorts member rows by gains, highest first", () => {
    useProgressionMock.mockReturnValue(ok(payload));
    renderCard();
    const names = screen
      .getAllByRole("button", { expanded: false })
      .map((b) => b.textContent ?? "");
    expect(names[0]).toContain("bob");
    expect(names[1]).toContain("alice");
  });

  it("renders nothing when the viewer lacks the skills grant (403)", () => {
    useProgressionMock.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      error: { response: { status: 403 } },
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

  it("says so, instead of charting zeros, when the team has no ratings in the year", () => {
    useProgressionMock.mockReturnValue(
      ok({
        ...payload,
        summary: { gains: 0, drops: 0, certified: 1, member_count: 2 },
        members: payload.members.map((m) => ({
          ...m,
          gains: 0,
          drops: 0,
          monthly_average: [{ month: "2026-01-01", value: null }],
          skills: [],
        })),
      })
    );
    renderCard();
    expect(screen.getByText("No skill ratings recorded in 2026.")).toBeInTheDocument();
    expect(screen.queryByText(/gained/)).not.toBeInTheDocument();
    expect(screen.getByText("1 currently certified, dated in 2026")).toBeInTheDocument();
  });

  it("expands a member row to show per-skill lines", () => {
    useProgressionMock.mockReturnValue(ok(payload));
    renderCard();
    const alice = screen.getByRole("button", { name: /alice/ });
    expect(alice).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(alice);
    expect(alice).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Python")).toBeInTheDocument();
  });

  it("describes a rise then drop by range, last value and month-by-month gaps", () => {
    const rising = {
      ...payload,
      months: ["2026-01-01", "2026-02-01", "2026-03-01", "2026-04-01"],
      members: [
        {
          ...payload.members[0],
          monthly_average: [
            { month: "2026-01-01", value: 2 },
            { month: "2026-02-01", value: 5 },
            { month: "2026-03-01", value: null },
            { month: "2026-04-01", value: 3 },
          ],
          skills: [],
        },
      ],
    };
    useProgressionMock.mockReturnValue(ok(rising));
    renderCard();
    const summary = screen.getByText(/levels 2 to 5, last 3/);
    expect(summary).toHaveTextContent("Mar not rated");
    expect(summary).toHaveTextContent("Feb 5");
  });

  it("shows gains and drops even when no month was sampled", () => {
    useProgressionMock.mockReturnValue(
      ok({
        ...payload,
        summary: { gains: 1, drops: 0, certified: 0, member_count: 1 },
        members: [
          {
            ...payload.members[0],
            gains: 1,
            drops: 0,
            monthly_average: [{ month: "2026-01-01", value: null }],
            skills: [],
          },
        ],
      })
    );
    const { container } = renderCard();
    expect(container.querySelector("p.text-4xl")).toHaveTextContent("1 gained, 0 dropped");
    expect(screen.queryByText(/No skill ratings recorded/)).not.toBeInTheDocument();
  });

  it("does not describe months after the server's current month", () => {
    useProgressionMock.mockReturnValue(
      ok({
        ...payload,
        months: ["2026-01-01", "2026-02-01", "2026-03-01", "2026-04-01"],
        today: "2026-02-15",
        members: [
          {
            ...payload.members[0],
            monthly_average: [
              { month: "2026-01-01", value: 2 },
              { month: "2026-02-01", value: 3 },
              { month: "2026-03-01", value: 4 },
              { month: "2026-04-01", value: 5 },
            ],
            skills: [],
          },
        ],
      })
    );
    renderCard();
    const summary = screen.getByText(/levels 2 to 3, last 3/);
    expect(summary).toHaveTextContent("Feb 3");
    expect(summary).not.toHaveTextContent("Mar");
    expect(summary).not.toHaveTextContent("Apr");
  });
});

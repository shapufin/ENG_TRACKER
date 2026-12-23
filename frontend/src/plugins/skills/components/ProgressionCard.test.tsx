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

describe("ProgressionCard", () => {
  beforeEach(() => {
    useProgressionMock.mockReset();
  });

  it("shows gains and drops as text with the summary count", () => {
    useProgressionMock.mockReturnValue({ data: payload, isLoading: false, isError: false });
    renderCard();
    expect(screen.getByText("3 gained, 1 dropped")).toBeInTheDocument();
    expect(screen.getByText("2 currently certified, dated in 2026")).toBeInTheDocument();
  });

  it("sorts member rows by gains, highest first", () => {
    useProgressionMock.mockReturnValue({ data: payload, isLoading: false, isError: false });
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

  it("expands a member row to show per-skill lines", () => {
    useProgressionMock.mockReturnValue({ data: payload, isLoading: false, isError: false });
    renderCard();
    const alice = screen.getByRole("button", { name: /alice/ });
    expect(alice).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(alice);
    expect(alice).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Python")).toBeInTheDocument();
  });
});

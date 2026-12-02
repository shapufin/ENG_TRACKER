import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { TeamFilterBar } from "./TeamFilterBar";

const selectContentClassNames = vi.hoisted(() => ({
  values: [] as (string | undefined)[],
}));

vi.mock("@/components/ui/select", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/ui/select")>();
  return {
    ...actual,
    SelectContent: (props: { className?: string }) => {
      selectContentClassNames.values.push(props.className);
      return null;
    },
  };
});

const baseProps = {
  searchQuery: "",
  onSearchQueryChange: vi.fn(),
  filterStatus: "all" as const,
  onFilterStatusChange: vi.fn(),
  filterTeam: "all",
  onFilterTeamChange: vi.fn(),
  dateFrom: "",
  onDateFromChange: vi.fn(),
  dateTo: "",
  onDateToChange: vi.fn(),
  memberGroupMode: "range" as const,
  onMemberGroupModeChange: vi.fn(),
  availableTeams: [{ id: 1, name: "Alpha" }],
  rangeGroupLabel: "By Day",
};

describe("TeamFilterBar", () => {
  it("renders on a flat non-hover-lift GlassCard", () => {
    const { container } = render(<TeamFilterBar {...baseProps} />);

    const card = container.querySelector("[class*='shadow-card']");
    expect(card).toBeInTheDocument();
    expect(card?.className).not.toContain("surface-lift");
    expect(card?.className).not.toContain("hover:-translate-y-1");
  });
});

describe("TeamFilterBar mockup controls", () => {
  beforeEach(() => {
    selectContentClassNames.values = [];
  });

  it("marks the clicked grouping option selected and reports its value", () => {
    const onMemberGroupModeChange = vi.fn();
    const { rerender } = render(
      <TeamFilterBar {...baseProps} onMemberGroupModeChange={onMemberGroupModeChange} />
    );

    const listOption = screen.getByRole("button", { name: "List" });
    expect(listOption).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(listOption);
    expect(onMemberGroupModeChange).toHaveBeenCalledWith("none");

    rerender(
      <TeamFilterBar
        {...baseProps}
        memberGroupMode="none"
        onMemberGroupModeChange={onMemberGroupModeChange}
      />
    );
    expect(screen.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true");
  });

  it("renders the segmented grouping control with a 'Group' label and a primary-tinted selected option", () => {
    render(<TeamFilterBar {...baseProps} />);

    expect(screen.getByText("Group")).toBeInTheDocument();

    const selected = screen.getByRole("button", { name: "By Day" });
    expect(selected).toHaveClass("bg-primary/10");
    expect(selected).toHaveClass("text-primary");
    expect(selected).toHaveClass("border-primary/30");
  });

  it("passes the mockup dropdown surface class to the status and team selects", () => {
    render(<TeamFilterBar {...baseProps} />);

    expect(selectContentClassNames.values.length).toBeGreaterThanOrEqual(2);
    for (const className of selectContentClassNames.values) {
      expect(className).toContain("shadow-pop");
      expect(className).toContain("border-border");
    }
  });

  it("supports ArrowRight and ArrowLeft keyboard navigation across grouping options", () => {
    render(<TeamFilterBar {...baseProps} />);
    const byDay = screen.getByRole("button", { name: "By Day" });
    const list = screen.getByRole("button", { name: "List" });

    byDay.focus();
    expect(document.activeElement).toBe(byDay);

    fireEvent.keyDown(byDay, { key: "ArrowRight" });
    expect(document.activeElement).toBe(list);

    fireEvent.keyDown(list, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(byDay);
  });
});

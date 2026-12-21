import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { SegmentedSwitch } from "./SegmentedSwitch";

describe("SegmentedSwitch", () => {
  it("renders group label, marks active option with aria-pressed, and calls onChange", () => {
    const onChange = vi.fn();
    render(
      <SegmentedSwitch
        ariaLabel="Grouping"
        value="a"
        onChange={onChange}
        options={[
          { value: "a", label: "Alpha" },
          { value: "b", label: "Beta" },
        ]}
      />
    );

    const group = screen.getByRole("group", { name: "Grouping" });
    expect(group).toBeInTheDocument();

    const alpha = screen.getByRole("button", { name: "Alpha" });
    const beta = screen.getByRole("button", { name: "Beta" });
    expect(alpha).toHaveAttribute("aria-pressed", "true");
    expect(alpha).toHaveClass("bg-primary", "text-primary-foreground");
    expect(beta).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(beta);
    expect(onChange).toHaveBeenCalledWith("b");
  });

  it("supports null value (no option pressed) and ink tone styling", () => {
    const { rerender } = render(
      <SegmentedSwitch
        ariaLabel="Preset"
        tone="ink"
        value={null}
        onChange={vi.fn()}
        options={[
          { value: "today", label: "Today" },
          { value: "month", label: "This month" },
        ]}
      />
    );

    expect(screen.getByRole("button", { name: "Today" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "This month" })).toHaveAttribute(
      "aria-pressed",
      "false"
    );

    rerender(
      <SegmentedSwitch
        ariaLabel="Preset"
        tone="ink"
        value="today"
        onChange={vi.fn()}
        options={[
          { value: "today", label: "Today" },
          { value: "month", label: "This month" },
        ]}
      />
    );
    expect(screen.getByRole("button", { name: "Today" })).toHaveClass(
      "bg-foreground",
      "text-background",
      "focus-visible:ring-offset-1"
    );
  });
});

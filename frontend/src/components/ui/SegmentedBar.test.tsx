import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { SegmentedBar } from "./progress";

const segments = [
  { key: "used", value: 40, className: "bg-primary" },
  { key: "pending", value: 0, className: "bg-warning" },
  { key: "over", value: 140, className: "bg-destructive" },
];

describe("SegmentedBar", () => {
  it("is a labelled image with one fill per segment, clamped to 0-100%", () => {
    render(<SegmentedBar label="40 of 100 days used" segments={segments} />);
    const bar = screen.getByRole("img", { name: "40 of 100 days used" });
    const fills = Array.from(bar.querySelectorAll<HTMLElement>("[data-segment]"));
    expect(fills.map((f) => [f.dataset.segment, f.style.width])).toEqual([
      ["used", "40%"],
      ["pending", "0%"],
      ["over", "100%"],
    ]);
    expect(fills[0].className).toContain("motion-reduce:transition-none");
  });

  it("is hidden from assistive tech when the figure is already printed beside it", () => {
    const { container } = render(<SegmentedBar segments={segments} className="w-20" />);
    const bar = container.firstElementChild as HTMLElement;
    expect(bar).toHaveAttribute("aria-hidden", "true");
    expect(bar).not.toHaveAttribute("role");
    expect(bar.className).toContain("w-20");
  });
});

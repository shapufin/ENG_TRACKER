import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { TeamStatusLabel } from "./TeamStatusLabel";

describe("TeamStatusLabel", () => {
  it("renders known statuses with their label and tone", () => {
    render(<TeamStatusLabel status="approved" />);
    expect(screen.getByText("Approved")).toBeInTheDocument();
  });

  it("renders an unknown status as the raw muted text, never as Pending", () => {
    render(<TeamStatusLabel status="on_hold" />);
    const el = screen.getByText("on_hold");
    expect(el).toBeInTheDocument();
    expect(el.className).toContain("text-muted-foreground");
    expect(screen.queryByText("Pending")).not.toBeInTheDocument();
  });
});

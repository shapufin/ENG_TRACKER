import { render, screen } from "@testing-library/react";
import { AlertTriangle } from "lucide-react";
import { describe, expect, it } from "vitest";
import { AttentionCard } from "./AttentionCard";

describe("AttentionCard", () => {
  it("is a flat cell, with the tone on the figure", () => {
    render(
      <AttentionCard
        icon={AlertTriangle}
        category="Alert"
        title="Over"
        hint="Filters"
        count={2}
        tone="danger"
      />
    );
    const cell = screen.getByRole("button");
    expect(cell.className.split(" ")).not.toContain("border");
    expect(screen.getByText("2").className).toMatch(/text-tone-danger/);
  });
});

import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { CardFooterBand, CardHeaderBand } from "./CardBands";

describe("CardHeaderBand", () => {
  it("renders an h2 by default with badge, description and actions", () => {
    render(
      <CardHeaderBand
        title="Team"
        badge={<span>4</span>}
        description="Paired with you"
        actions={<button type="button">Refresh</button>}
      />
    );
    expect(screen.getByRole("heading", { level: 2, name: "Team" })).toBeInTheDocument();
    expect(screen.getByText("4")).toBeInTheDocument();
    expect(screen.getByText("Paired with you").className).toContain("text-muted-foreground");
    expect(screen.getByRole("button", { name: "Refresh" })).toBeInTheDocument();
  });

  it("supports an h3 for cards nested under a section heading", () => {
    render(<CardHeaderBand as="h3" title="Trend" />);
    expect(screen.getByRole("heading", { level: 3, name: "Trend" })).toBeInTheDocument();
  });
});

describe("CardFooterBand", () => {
  it("is a tinted, divided strip with 12px text", () => {
    render(<CardFooterBand>Showing 1 of 1</CardFooterBand>);
    const band = screen.getByText("Showing 1 of 1");
    expect(band.className).toContain("border-t");
    expect(band.className).toContain("text-xs");
  });
});

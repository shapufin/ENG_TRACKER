import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { DrillLink } from "./DrillLink";

describe("DrillLink", () => {
  it("is a link with a decorative arrow and a 44px coarse-pointer target", () => {
    render(
      <MemoryRouter>
        <DrillLink to="/pm/line-managers/7">Open</DrillLink>
      </MemoryRouter>
    );
    const link = screen.getByRole("link", { name: "Open" });
    expect(link).toHaveAttribute("href", "/pm/line-managers/7");
    expect(link.className).toContain("pointer-coarse:min-h-11");
    expect(link.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });
});

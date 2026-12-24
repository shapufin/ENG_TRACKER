import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TeamGroupControl } from "./TeamGroupControl";

describe("TeamGroupControl touch size", () => {
  it("is 44px on coarse pointers and does not clip inside the fixed-height track", () => {
    render(
      <TeamGroupControl
        options={[{ label: "List", value: "none" }]}
        selected="none"
        onChange={() => undefined}
      />
    );
    expect(screen.getByRole("button").className).toContain("pointer-coarse:h-11");
    expect(screen.getByRole("group").className).toContain("pointer-coarse:h-auto");
  });
});

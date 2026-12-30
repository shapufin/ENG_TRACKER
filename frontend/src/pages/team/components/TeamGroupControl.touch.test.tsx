import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TeamGroupControl } from "./TeamGroupControl";

describe("TeamGroupControl touch size", () => {
  it("is 44px on coarse pointers", () => {
    render(
      <TeamGroupControl
        options={[{ label: "List", value: "none" }]}
        selected="none"
        onChange={() => undefined}
      />
    );
    expect(screen.getByRole("button").className).toContain("pointer-coarse:min-h-11");
  });
});

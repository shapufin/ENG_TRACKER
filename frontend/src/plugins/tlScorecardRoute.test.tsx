import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProgressionBoundary } from "./tlScorecardRoute";

let shouldThrow = true;
const Flaky = () => {
  if (shouldThrow) throw new Error("chunk failed");
  return <p>recovered</p>;
};

describe("ProgressionBoundary", () => {
  afterEach(() => {
    shouldThrow = true;
    vi.restoreAllMocks();
  });

  it("contains a failed card load and recovers on retry", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <ProgressionBoundary>
        <Flaky />
      </ProgressionBoundary>
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Skill progression could not be loaded.");
    shouldThrow = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.getByText("recovered")).toBeInTheDocument();
  });
});

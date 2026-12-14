import { fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { describe, expect, it, vi } from "vitest";
import type { ProgressionCardProps } from "./skills/components/ProgressionCard";
import { ProgressionBoundary, ReadinessBoundary } from "./tlScorecardRoute";

describe("ProgressionBoundary", () => {
  it("loads the card again on Try again after a failed chunk load", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const Stub: React.FC<ProgressionCardProps> = ({ year }) => <p>card {year}</p>;
    const load = vi
      .fn()
      .mockImplementationOnce(() => Promise.reject(new Error("chunk failed")))
      .mockImplementation(() => Promise.resolve({ default: Stub }));

    render(<ProgressionBoundary tlId={1} year={2026} load={load} />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Skill progression could not be loaded."
    );
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("card 2026")).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(2);
    vi.restoreAllMocks();
  });
});

describe("ReadinessBoundary", () => {
  it("contains a failed chunk load and passes the month props on retry", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const load = vi
      .fn()
      .mockImplementationOnce(() => Promise.reject(new Error("chunk failed")))
      .mockImplementation(() =>
        Promise.resolve({
          default: ({ selectedMonth }: { selectedMonth: string }) => <p>panel {selectedMonth}</p>,
        })
      );

    render(
      <ReadinessBoundary selectedMonth="2026-12-01" currentBusinessMonth="2026-12" load={load} />
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Skills readiness could not be loaded."
    );
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("panel 2026-12-01")).toBeInTheDocument();
    vi.restoreAllMocks();
  });
});

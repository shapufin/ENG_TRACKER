import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { buildRosterColumns } from "./rosterColumns";
import type { TeamMemberSummary } from "../../types/tlScorecard";

const column = (id: string) =>
  buildRosterColumns(() => {}, false, true).find((item) => item.id === id)!;

describe("buildRosterColumns", () => {
  it("never auto-hides Governance", () => {
    expect(column("governance").meta?.priority).toBeUndefined();
  });

  it("shows a dash for an empty wage", () => {
    const cell = column("wage").cell as (context: unknown) => React.ReactElement;
    render(
      cell({
        row: { original: { wage: { gross_monthly: null, status: "ok" } } as TeamMemberSummary },
      })
    );
    expect(screen.getByText("—")).toBeInTheDocument();
    expect(screen.getByText("No wage")).toHaveClass("sr-only");
  });
});

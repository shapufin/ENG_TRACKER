import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { HbprAttentionSummary } from "./HbprAttentionSummary";
import type { HbprNeedsAttention } from "../../types/tlScorecard";

vi.mock("@/components/ui/GlassCard", () => ({
  GlassCard: ({ children, className }: any) => <div className={className}>{children}</div>,
}));

const ATTENTION: HbprNeedsAttention = {
  cadence_overdue: 2,
  cadence_due: 1,
  cadence_missing: 0,
  missing_mid_year_evidence: 1,
  missing_year_end_evidence: 0,
  recent_evidence: 3,
};

const renderSummary = (attention: HbprNeedsAttention = ATTENTION) =>
  render(
    <MemoryRouter>
      <HbprAttentionSummary attention={attention} recentDays={30} year={2026} />
    </MemoryRouter>
  );

describe("HbprAttentionSummary", () => {
  it("labels overdue cadence with an icon and the word Overdue, never a one-sided accent border", () => {
    const { container } = renderSummary();

    // The banned accent bar: a coloured border on one side only.
    expect(container.innerHTML).not.toMatch(/border-l-4|border-t-4/);

    const overdueBadge = screen.getByText("Overdue");
    expect(overdueBadge.querySelector("svg")).not.toBeNull();
  });

  it("does not render an overdue status when nothing is overdue", () => {
    renderSummary({ ...ATTENTION, cadence_overdue: 0 });

    expect(screen.queryByText("Overdue")).not.toBeInTheDocument();
  });

  it("lets a cell shrink below its preferred width on a very narrow screen", () => {
    renderSummary();
    const cell = screen.getAllByRole("listitem")[0];
    expect(cell).toHaveClass("min-w-0", "basis-56", "flex-1");
  });

  it("shows the all-clear callout when every count is zero", () => {
    renderSummary({
      cadence_overdue: 0,
      cadence_due: 0,
      cadence_missing: 0,
      missing_mid_year_evidence: 0,
      missing_year_end_evidence: 0,
      recent_evidence: 0,
    });

    expect(screen.getByText("Nothing needs your attention")).toBeInTheDocument();
  });
});

describe("HbprAttentionSummary gap links", () => {
  it("sends each gap to the Line Managers who have it", () => {
    renderSummary({ ...ATTENTION, missing_year_end_evidence: 2 });
    const hrefs = screen.getAllByRole("link").map((link) => link.getAttribute("href"));
    for (const gap of ["cadence_overdue", "cadence_due", "epr_mid_year", "epr_year_end"]) {
      expect(hrefs).toContain(`/hbpr?view=leaders&year=2026&gap=${gap}`);
    }
  });
});

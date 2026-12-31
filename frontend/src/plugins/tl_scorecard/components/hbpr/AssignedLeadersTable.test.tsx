import React from "react";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MOBILE_CARD_QUERY } from "@/components/ui/DataTableCards";
import { currentBusinessMonthKey } from "@/lib/date-format-utils";
import { AssignedLeadersTable } from "./AssignedLeadersTable";
import type { HbprLeaderRow } from "../../types/tlScorecard";

// jsdom has no ResizeObserver and DataTable observes its scroll container.
// Assigned (not `stubGlobal`) so `unstubAllGlobals` in afterEach cannot delete
// it out from under a later DataTable test in the same worker.
if (!("ResizeObserver" in globalThis)) {
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

const LEADER = {
  id: 8,
  name: "Alba Leader",
  assignment_id: 11,
  cadence: "weekly",
  team_size: 4,
  last_meeting_on: null,
  next_due_on: "2026-10-11",
  cadence_status: "on_track",
  epr_mid_year: false,
  epr_year_end: false,
  epr_stages: [],
  cadence_missing: false,
  evidence_count: 0,
  last_evidence_on: null,
} as HbprLeaderRow;

const renderTable = (leaders: HbprLeaderRow[], year = 2026) =>
  render(
    <MemoryRouter>
      <AssignedLeadersTable leaders={leaders} year={year} />
    </MemoryRouter>
  );

/** DataTable renders one layout at a time: below md it is the card list. */
const renderCards = (leaders: HbprLeaderRow[], year = 2026) => {
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockImplementation((query: string) => ({
      matches: query === MOBILE_CARD_QUERY,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }))
  );
  return renderTable(leaders, year);
};

afterEach(() => vi.unstubAllGlobals());

describe("AssignedLeadersTable", () => {
  it("offers the leader-scoped evidence action on the table and the mobile card", () => {
    const expectedHref = "/hbpr?view=evidence&year=2026&leader=8";
    const table = renderTable([LEADER]);
    expect(
      within(screen.getByRole("table")).getByRole("link", { name: /squad meeting.*alba leader/i })
    ).toHaveAttribute("href", expectedHref);
    table.unmount();

    renderCards([LEADER]);
    expect(
      within(screen.getByRole("list")).getByRole("link", { name: /squad meeting.*alba leader/i })
    ).toHaveAttribute("href", expectedHref);
  });

  it("scopes the evidence action to the reporting year it was given", () => {
    renderTable([LEADER], 2025);

    expect(screen.getAllByRole("link", { name: /squad meeting.*alba leader/i })[0]).toHaveAttribute(
      "href",
      "/hbpr?view=evidence&year=2025&leader=8"
    );
  });

  it("does not repeat the column header as the next-meeting slot label", () => {
    // Far-past due date: not this business month, so the slot reads "Next meeting".
    renderTable([{ ...LEADER, next_due_on: "2000-01-15" }]);

    // Only the column header says "Next meeting"; the cell's slot label is hidden.
    expect(within(screen.getByRole("table")).getAllByText("Next meeting")).toHaveLength(1);
    expect(screen.getByRole("table")).toHaveTextContent("Scheduled");
  });

  it("does not repeat the card label as the next-meeting slot label on phones", () => {
    renderCards([{ ...LEADER, next_due_on: "2000-01-15" }]);

    expect(within(screen.getByRole("list")).getAllByText("Next meeting")).toHaveLength(1);
    expect(screen.getByRole("list")).toHaveTextContent("Scheduled");
  });

  it("keeps the this-month slot label and its chip on the table and phones", () => {
    const thisMonthDue = `${currentBusinessMonthKey()}-15`;
    const table = renderTable([{ ...LEADER, next_due_on: thisMonthDue }]);
    expect(within(screen.getByRole("table")).getByText("This month's meeting")).toBeInTheDocument();
    expect(screen.getByRole("table")).toHaveTextContent("Not done yet");
    table.unmount();

    renderCards([{ ...LEADER, next_due_on: thisMonthDue }]);
    expect(within(screen.getByRole("list")).getByText("This month's meeting")).toBeInTheDocument();
    expect(screen.getByRole("list")).toHaveTextContent("Not done yet");
  });

  it("shows the empty state and no table when no leaders are assigned", () => {
    renderTable([]);

    expect(screen.getByText(/no line managers assigned/i)).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("heads the headcount column Members and counts in words", () => {
    renderTable([{ ...LEADER, team_size: 1 }]);
    const table = screen.getByRole("table");
    expect(within(table).getByRole("columnheader", { name: /members/i })).toBeInTheDocument();
    expect(within(table).getByText("1 member")).toBeInTheDocument();
  });

  it("writes dates as dd/mm/yyyy and says Overdue only once per row", () => {
    renderTable([
      { ...LEADER, next_due_on: "2000-01-15", cadence_status: "overdue" } as HbprLeaderRow,
    ]);
    const table = screen.getByRole("table");
    expect(within(table).getByText("15/01/2000")).toBeInTheDocument();
    expect(within(table).getAllByText("Overdue")).toHaveLength(1);
  });

  it("sources its header from the shared table contract", () => {
    renderTable([LEADER]);

    const ths = [...screen.getByRole("table").querySelectorAll("thead th")];
    expect(ths).toHaveLength(8);
    for (const th of ths) {
      // The header comes from TABLE_HEAD_CELL_CLASS (DataTable composes it), so
      // assert the contract's typography rather than exact string equality.
      expect(th.className).toContain("text-muted-foreground");
      expect(th.className).toContain("font-bold");
      expect(th.className).not.toContain("uppercase");
      expect(th.className).not.toContain("tracking-wider");
    }
    expect(ths[7].className).toContain("text-right");
  });
});

describe("AssignedLeadersTable gap filter", () => {
  it("lists only the Line Managers with the gap, and offers to show all", () => {
    render(
      <MemoryRouter>
        <AssignedLeadersTable
          leaders={[
            LEADER,
            { ...LEADER, id: 9, assignment_id: 12, name: "Done Leader", epr_mid_year: true },
          ]}
          year={2026}
          gap="epr_mid_year"
        />
      </MemoryRouter>
    );
    expect(screen.getByText("Alba Leader")).toBeInTheDocument();
    expect(screen.queryByText("Done Leader")).toBeNull();
    expect(screen.getByText("1 of 2 Line Managers: Mid-year EPR not logged")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Show all" })).toHaveAttribute(
      "href",
      "/hbpr?view=leaders&year=2026"
    );
  });
});

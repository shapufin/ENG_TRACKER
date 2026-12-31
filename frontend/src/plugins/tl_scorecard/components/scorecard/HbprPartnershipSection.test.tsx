import React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { HbprPartnershipSection } from "./HbprPartnershipSection";
import type { HbprPartnership, YearEndEvidencePack } from "../../types/tlScorecard";

// Radix Select is unreliable to drive via fireEvent in JSDOM: render it flat.
vi.mock("@/components/ui/select", () => {
  const Ctx = React.createContext<{ onValueChange?: (v: string) => void }>({});
  return {
    Select: ({
      children,
      onValueChange,
    }: {
      children: React.ReactNode;
      onValueChange?: (v: string) => void;
    }) => <Ctx.Provider value={{ onValueChange }}>{children}</Ctx.Provider>,
    SelectContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    SelectItem: ({ value, children }: { value: string; children: React.ReactNode }) => {
      const ctx = React.useContext(Ctx);
      return (
        <button type="button" role="option" onClick={() => ctx.onValueChange?.(value)}>
          {children}
        </button>
      );
    },
    SelectTrigger: ({ id, children }: { id?: string; children: React.ReactNode }) => (
      <button type="button" role="combobox" id={id}>
        {children}
      </button>
    ),
    SelectValue: ({ placeholder }: { placeholder?: string }) => <span>{placeholder}</span>,
  };
});

const PARTNERSHIP: HbprPartnership = {
  reporting_year: 2026,
  assignment: {
    id: 11,
    hbpr: { id: 5, name: "Elda Partner" },
    cadence: "weekly",
    cadence_missing: false,
    cadence_day_of_week: null,
    cadence_nth_week: null,
    can_edit_cadence: true,
    effective_from: "2026-01-01",
    last_meeting_on: "2026-03-01",
    next_due_on: "2026-03-08",
    cadence_status: "on_track",
    epr_mid_year: false,
    epr_year_end: false,
    evidence_count: 1,
    last_evidence_on: "2026-03-01",
  },
};

const PACK: YearEndEvidencePack = {
  assignment: {
    id: 11,
    albanian_tl_name: "Enri Leader",
    hbpr_name: "Elda Partner",
    cadence: "weekly",
    effective_from: "2026-01-01",
    effective_to: null,
  },
  year: 2026,
  cadence_expected: 40,
  cadence_held: 31,
  coverage_pct: 77.5,
  meetings: [],
  epr_mid_year: null,
  epr_year_end: null,
  employee_epr: [],
};

const renderSection = (
  overrides: Partial<React.ComponentProps<typeof HbprPartnershipSection>> = {}
) => {
  const onUpdateCadence = vi.fn().mockResolvedValue(undefined);
  const onRetry = vi.fn();
  const loadEvidencePack = vi.fn().mockResolvedValue(PACK);
  const view = render(
    <HbprPartnershipSection
      partnership={PARTNERSHIP}
      year={2026}
      isLoading={false}
      isError={false}
      onRetry={onRetry}
      onUpdateCadence={onUpdateCadence}
      loadEvidencePack={loadEvidencePack}
      {...overrides}
    />
  );
  return { ...view, onUpdateCadence, onRetry, loadEvidencePack };
};

describe("HbprPartnershipSection", () => {
  beforeEach(() => vi.resetAllMocks());

  it("shows who the HBPR is, the cadence state and the EPR gaps", () => {
    renderSection();
    expect(screen.getByText("Elda Partner")).toBeInTheDocument();
    expect(screen.getByText("On track")).toBeInTheDocument();
    expect(screen.getByText("Mid-year EPR")).toBeInTheDocument();
    expect(screen.getByText("Year-end EPR")).toBeInTheDocument();
    expect(screen.getAllByText("Not logged")).toHaveLength(2);
  });

  it("puts the partnership actions inside the hero card header", () => {
    renderSection();
    const hero = screen.getByTestId("hbpr-hero-header");
    expect(within(hero).getByRole("button", { name: /year-end summary/i })).toBeInTheDocument();
    expect(within(hero).getByRole("button", { name: /change schedule/i })).toBeInTheDocument();
  });

  it("labels the past meeting as held, and says None yet before any meeting", () => {
    renderSection();
    expect(screen.getByText("Last meeting held")).toBeInTheDocument();
    expect(screen.queryByText("Last held")).not.toBeInTheDocument();

    renderSection({
      partnership: {
        ...PARTNERSHIP,
        assignment: { ...PARTNERSHIP.assignment!, last_meeting_on: null },
      },
    });
    expect(screen.getByText("None yet")).toBeInTheDocument();
  });

  const MISSING: HbprPartnership = {
    ...PARTNERSHIP,
    assignment: {
      ...PARTNERSHIP.assignment!,
      cadence: null,
      cadence_display: "Not set",
      cadence_missing: true,
      next_due_on: null,
      last_meeting_on: null,
      cadence_status: "cadence_not_set",
    },
  };

  it("asks the Line Manager to set a missing cadence and requires a choice", async () => {
    const { onUpdateCadence } = renderSection({ partnership: MISSING });
    expect(screen.getByText("Set your Squad Meeting schedule")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Choose schedule" }));
    const save = await screen.findByRole("button", { name: /save schedule/i });
    expect(save).toBeDisabled();
    fireEvent.click(screen.getByRole("option", { name: "Weekly" }));
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await waitFor(() =>
      expect(onUpdateCadence).toHaveBeenCalledWith({
        cadence: "weekly",
        cadence_day_of_week: null,
        cadence_nth_week: null,
      })
    );
  });

  it("hides the banner once the cadence is set", () => {
    renderSection();
    expect(screen.queryByText("Set your Squad Meeting schedule")).toBeNull();
  });

  it("hides the banner from a viewer who cannot edit the cadence", () => {
    renderSection({
      partnership: {
        ...MISSING,
        assignment: { ...MISSING.assignment!, can_edit_cadence: false },
      },
    });
    expect(screen.queryByText("Set your Squad Meeting schedule")).toBeNull();
    expect(screen.getByText(/Cadence not set/)).toBeInTheDocument();
  });

  it("changes the meeting schedule", async () => {
    const { onUpdateCadence } = renderSection();
    fireEvent.click(screen.getByRole("button", { name: /change schedule/i }));
    // It is the squad meeting's schedule, not a separate meeting with the HBPR.
    expect(await screen.findByRole("dialog")).toHaveTextContent(
      "How often you hold your squad meeting."
    );
    fireEvent.click(await screen.findByRole("option", { name: "Monthly" }));
    fireEvent.click(screen.getByRole("button", { name: /save schedule/i }));
    await waitFor(() =>
      expect(onUpdateCadence).toHaveBeenCalledWith({
        cadence: "monthly",
        cadence_day_of_week: null,
        cadence_nth_week: null,
      })
    );
  });

  it("sends the monthly weekday pattern", async () => {
    const { onUpdateCadence } = renderSection();
    fireEvent.click(screen.getByRole("button", { name: /change schedule/i }));
    fireEvent.click(await screen.findByRole("option", { name: "Monthly" }));
    // Defaults to 2nd + Thursday when no weekday pattern is stored yet.
    fireEvent.click(screen.getByRole("button", { name: "Specific weekday" }));
    expect(screen.getByRole("button", { name: "Specific weekday" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    fireEvent.click(screen.getByRole("button", { name: /save schedule/i }));
    await waitFor(() =>
      expect(onUpdateCadence).toHaveBeenCalledWith({
        cadence: "monthly",
        cadence_day_of_week: 3,
        cadence_nth_week: 2,
      })
    );
  });

  it("drops a stale weekday when switching to a day-of-month schedule", async () => {
    const base = PARTNERSHIP.assignment!;
    const { onUpdateCadence } = renderSection({
      partnership: { ...PARTNERSHIP, assignment: { ...base, cadence_day_of_week: 1 } },
    });
    fireEvent.click(screen.getByRole("button", { name: /change schedule/i }));
    fireEvent.click(await screen.findByRole("option", { name: "Monthly" }));
    fireEvent.click(screen.getByRole("button", { name: /save schedule/i }));
    await waitFor(() =>
      expect(onUpdateCadence).toHaveBeenCalledWith({
        cadence: "monthly",
        cadence_day_of_week: null,
        cadence_nth_week: null,
      })
    );
  });

  it("hides the schedule control when the server says no", () => {
    const base = PARTNERSHIP.assignment!;
    renderSection({
      partnership: { ...PARTNERSHIP, assignment: { ...base, can_edit_cadence: false } },
    });
    expect(screen.queryByRole("button", { name: /change schedule/i })).not.toBeInTheDocument();
  });

  it("lays last, next and EPR out as divided columns, without boxes inside the card", () => {
    renderSection();
    const columns = screen.getByTestId("hbpr-schedule-columns");
    expect(columns.className).toContain("md:divide-x");
    expect(columns.querySelector('[class*="rounded"][class*="border"]')).toBeNull();
  });

  it("shows nothing without an HBPR", () => {
    const { container } = renderSection({
      partnership: { reporting_year: 2026, assignment: null },
    });
    expect(container).toBeEmptyDOMElement();
  });

  it("says why a paused schedule has no next date", () => {
    const base = PARTNERSHIP.assignment!;
    renderSection({
      partnership: {
        ...PARTNERSHIP,
        assignment: { ...base, cadence_status: "paused", next_due_on: null },
      },
    });
    expect(screen.getByText("Paused")).toBeInTheDocument();
    expect(screen.getByText("Paused: you have no direct report.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /mark held|cancel meeting|log /i })).toBeNull();
  });

  it("shows a retryable error", () => {
    const { onRetry } = renderSection({ isError: true });
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(onRetry).toHaveBeenCalled();
  });

  it("opens the year-end evidence pack for the assignment", async () => {
    const { loadEvidencePack } = renderSection();
    fireEvent.click(screen.getByRole("button", { name: /year-end summary/i }));

    await waitFor(() => expect(loadEvidencePack).toHaveBeenCalledWith(11, 2026));
    expect(await screen.findByText("2026 year-end summary")).toBeInTheDocument();
    expect(screen.getByText("31/40")).toBeInTheDocument();
  });

  it("says when the next date moved because of a public holiday", () => {
    renderSection({
      partnership: {
        ...PARTNERSHIP,
        assignment: {
          ...PARTNERSHIP.assignment!,
          next_due_on: "2026-03-15",
          next_due_moved_from: "2026-03-08",
        },
      },
    });
    expect(screen.getByText(/Moved from .*public holiday/)).toBeInTheDocument();
  });
});

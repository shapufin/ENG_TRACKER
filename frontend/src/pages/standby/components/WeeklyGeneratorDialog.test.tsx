import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { WeeklyGeneratorDialog } from "./WeeklyGeneratorDialog";

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
      unobserve() {}
    }
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

interface PreviewEntry {
  date: string;
  start: string;
  end: string;
  hours: number;
  isWeekend: boolean;
  isEdited: boolean;
}

function makeProps(overrides: Record<string, unknown> = {}) {
  return {
    open: true,
    onOpenChange: vi.fn(),
    weeklyForm: {
      start_date: "",
      start_time: "22:00",
      end_time: "06:00",
      weekend_24h: false,
      user: "",
      description: "",
      client_ids: [] as number[],
    },
    weeklyPreview: [] as PreviewEntry[],
    users: [],
    clients: [{ id: 1, name: "E2E Test Client" }],
    isAdmin: false,
    isSubmitting: false,
    onSubmit: vi.fn(),
    onPatchWeeklyForm: vi.fn(),
    onUpdatePreviewRow: vi.fn(),
    onResetPreviewRow: vi.fn(),
    ...overrides,
  };
}

describe("WeeklyGeneratorDialog", () => {
  it("names the start date field and marks it required", () => {
    render(<WeeklyGeneratorDialog {...makeProps()} />);

    expect(screen.getByRole("textbox", { name: "Start Date" })).toBeRequired();
  });

  it("renders the weekend toggle as an accessible switch with an unchanged boolean payload", () => {
    const onPatchWeeklyForm = vi.fn();
    render(<WeeklyGeneratorDialog {...makeProps({ onPatchWeeklyForm })} />);

    const toggle = screen.getByRole("switch", { name: /weekend 24h/i });
    expect(toggle).not.toBeChecked();

    fireEvent.click(toggle);
    expect(onPatchWeeklyForm).toHaveBeenCalledWith({ weekend_24h: true });
  });

  it("gives every client checkbox an accessible name", () => {
    render(
      <WeeklyGeneratorDialog
        {...makeProps({
          clients: [
            { id: 1, name: "E2E Test Client" },
            { id: 2, name: "Second Client" },
          ],
        })}
      />
    );

    expect(screen.getByRole("checkbox", { name: "E2E Test Client" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Second Client" })).toBeInTheDocument();
  });

  it("sources the preview table header from the shared table contract", () => {
    const weeklyPreview: PreviewEntry[] = [
      {
        date: "2026-08-31",
        start: "22:00",
        end: "06:00",
        hours: 8,
        isWeekend: true,
        isEdited: false,
      },
    ];
    render(<WeeklyGeneratorDialog {...makeProps({ weeklyPreview })} />);

    // Radix Dialog portals to document.body, so query the document.
    // Header treatment is an explicit override of the Time Tracker mockups — see
    // DESIGN.md "Table header contract". Non-sticky headers are transparent.
    const thead = document.querySelector("thead");
    expect(thead?.className).toContain("border-b");
    expect(thead?.className).not.toContain("bg-muted/90");
    expect(thead?.className).not.toContain("backdrop-blur-sm");
  });

  it("groups the segments of one date under a day total and routes edits by row index", () => {
    const onUpdatePreviewRow = vi.fn();
    const row = (date: string, start: string, end: string, hours: number): PreviewEntry => ({
      date,
      start,
      end,
      hours,
      isWeekend: false,
      isEdited: false,
    });
    const weeklyPreview = [
      row("2026-11-16", "18:00", "00:00", 6),
      row("2026-11-17", "00:00", "09:00", 9),
      row("2026-11-17", "18:00", "00:00", 6),
      row("2026-11-18", "00:00", "00:00", 24),
    ];
    render(<WeeklyGeneratorDialog {...makeProps({ weeklyPreview, onUpdatePreviewRow })} />);

    expect(screen.getByText(/4 entries over 3 days/i)).toBeInTheDocument();
    expect(screen.getByText(/45h total/i)).toBeInTheDocument();
    // Tuesday has two segments: one header with the day total (15h), not two date cells.
    expect(screen.getAllByText("17/11/2026")).toHaveLength(1);
    expect(screen.getByText("Day total 15h")).toBeInTheDocument();
    // The second Tuesday segment is the third flat row (index 2).
    const hourInputs = screen.getAllByRole("spinbutton");
    expect(hourInputs).toHaveLength(4);
    fireEvent.change(hourInputs[2], { target: { value: "5" } });
    expect(onUpdatePreviewRow).toHaveBeenCalledWith(2, "hours", 5);
  });

  it("opens as a bottom sheet on phones", () => {
    render(<WeeklyGeneratorDialog {...makeProps()} />);
    expect(screen.getByRole("dialog").className).toContain("max-md:bottom-0");
  });
});

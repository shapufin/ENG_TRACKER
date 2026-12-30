import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { OvertimeSummaryCards } from "./OvertimeSummaryCards";

describe("OvertimeSummaryCards", () => {
  it("renders a collapsed disclosure by default and reveals all five stats when expanded", () => {
    const { container } = render(
      <OvertimeSummaryCards
        summary={{
          total_hours: 42,
          total_entries: 7,
          approved_hours: 30,
          pending_hours: 10,
          rejected_hours: 2,
          carried_hours: 3,
        }}
      />
    );

    const toggle = screen.getByRole("button", { name: /account monthly summary/i });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.getByRole("button", { name: /\+3h carried from last month/i })
    ).toBeInTheDocument();
    expect(screen.queryByText("TOTAL HOURS")).not.toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");

    for (const label of [
      "TOTAL HOURS",
      "ENTRIES INCL. REJECTED",
      "APPROVED HOURS",
      "PENDING HOURS",
      "REJECTED HOURS",
    ]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }

    // Converged on the shared ui/StatCard: values use tabular-nums.
    expect(container.querySelectorAll(".tabular-nums").length).toBeGreaterThanOrEqual(5);

    // The older dashboard/StatCard variant rendered icons inside
    // bg-linear-to-br boxes — the shared ui/StatCard does not.
    expect(container.querySelector(".bg-linear-to-br")).toBeNull();
  });

  it("uses two columns on phones and tablets and five only on wide screens", () => {
    const { container } = render(
      <OvertimeSummaryCards
        summary={{
          total_hours: 1,
          total_entries: 1,
          approved_hours: 1,
          pending_hours: 0,
          rejected_hours: 0,
        }}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /account monthly summary/i }));
    const grid = container.querySelector(".grid") as HTMLElement;
    expect(grid).toHaveClass("grid-cols-2", "lg:grid-cols-5");
    expect(grid).not.toHaveClass("md:grid-cols-5");
  });

  it("wraps every icon in a tone well with a micro label", () => {
    const { container } = render(
      <OvertimeSummaryCards
        summary={{
          total_hours: 42,
          total_entries: 7,
          approved_hours: 30,
          pending_hours: 10,
          rejected_hours: 2,
        }}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /account monthly summary/i }));
    expect(container.querySelectorAll('[class*="bg-tone-"]').length).toBeGreaterThanOrEqual(5);
  });

  it("renders nothing when summary is missing", () => {
    const { container } = render(<OvertimeSummaryCards summary={null} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("renders no progress bars for the Employee-flavored card (default)", () => {
    const { container } = render(
      <OvertimeSummaryCards
        summary={{
          total_hours: 40,
          total_entries: 8,
          approved_hours: 30,
          pending_hours: 8,
          rejected_hours: 2,
        }}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /account monthly summary/i }));
    expect(container.querySelectorAll('[data-testid="stat-card-progress-fill"]')).toHaveLength(0);
  });

  it("renders TL-flavored progress bars with mockup-matching ratios when isTeamLeader", () => {
    const { container } = render(
      <OvertimeSummaryCards
        isTeamLeader
        summary={{
          total_hours: 40, // approved + pending: the server leaves rejected hours out
          total_entries: 9,
          approved_hours: 30,
          pending_hours: 10,
          rejected_hours: 60,
        }}
      />
    );

    expect(
      screen.getByText("(40h total · 30h approved · 60h rejected, not counted)")
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /account monthly summary/i }));
    const fills = container.querySelectorAll('[data-testid="stat-card-progress-fill"]');
    expect(fills).toHaveLength(5);
    expect((fills[2] as HTMLElement).style.width).toBe("75%"); // approved_hours / total_hours
    expect((fills[3] as HTMLElement).style.width).toBe("25%"); // pending_hours / total_hours
    expect((fills[4] as HTMLElement).style.width).toBe("60%"); // rejected_hours / (total_hours + rejected_hours)
  });

  it("shows a +N carried badge on total hours only when hours were carried in", () => {
    const base = {
      total_hours: 11,
      total_entries: 2,
      approved_hours: 11,
      pending_hours: 0,
      rejected_hours: 0,
    };
    const { rerender } = render(<OvertimeSummaryCards summary={{ ...base, carried_hours: 3 }} />);
    expect(screen.getByRole("button", { name: "+3h carried from last month" })).toHaveTextContent(
      "+3"
    );

    rerender(<OvertimeSummaryCards summary={{ ...base, carried_hours: 0 }} />);
    expect(screen.queryByRole("button", { name: /carried from last month/ })).toBeNull();

    // The API serialises decimals as strings.
    rerender(
      <OvertimeSummaryCards summary={{ ...base, carried_hours: "2.50" as unknown as number }} />
    );
    expect(
      screen.getByRole("button", { name: "+2.5h carried from last month" })
    ).toBeInTheDocument();
  });
});

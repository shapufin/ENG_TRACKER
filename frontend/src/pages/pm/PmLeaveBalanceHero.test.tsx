import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PmLeaveBalanceHero } from "./PmLeaveBalanceHero";
import type { PmLeaveBalance } from "@/services/pmWorkspaceService";

const balance = (overrides: Partial<PmLeaveBalance> = {}): PmLeaveBalance => ({
  year: 2026,
  allowance: 20,
  carry_over: 2,
  used: 5,
  pending: 2,
  remaining: 15,
  ...overrides,
});

describe("PmLeaveBalanceHero", () => {
  it("shows remaining days, used-of-total percentage and the four-way breakdown", () => {
    render(<PmLeaveBalanceHero balance={balance()} />);
    expect(screen.getByText("15")).toBeInTheDocument();
    expect(screen.getByText(/days remaining/i)).toBeInTheDocument();
    // remaining already excludes pending: 22 total - 5 used - 2 pending = 15.
    expect(screen.getByText(/pending.*already/i)).toBeInTheDocument();
    expect(screen.getByText(/5\s*\/\s*22|5 \/ 22|5 of 22/i)).toBeInTheDocument();
    expect(screen.getByText("2026 allowance")).toBeInTheDocument();
    expect(screen.getByText("2025 carry-over")).toBeInTheDocument();
    expect(screen.getByText("Used (2026)")).toBeInTheDocument();
    expect(screen.getByText("Remaining")).toBeInTheDocument();
  });

  it("caps the bar at 100% when used plus pending exceeds the total", () => {
    render(<PmLeaveBalanceHero balance={balance({ used: 30, pending: 10, remaining: 0 })} />);
    const bar = screen.getByRole("img", { name: /annual leave/i });
    const segments = bar.querySelectorAll("[data-segment]");
    const totalWidth = Array.from(segments).reduce(
      (sum, el) => sum + Number((el as HTMLElement).style.width.replace("%", "") || 0),
      0
    );
    expect(totalWidth).toBeLessThanOrEqual(100);
  });

  it("does not divide by zero when the total is empty", () => {
    render(<PmLeaveBalanceHero balance={balance({ allowance: 0, carry_over: 0 })} />);
    expect(screen.getByRole("img", { name: /annual leave/i })).toBeInTheDocument();
    expect(screen.getByText("0% used")).toBeInTheDocument();
  });

  it("shows an honest unavailable state for a null balance", () => {
    render(<PmLeaveBalanceHero balance={null} />);
    expect(screen.getByText(/balance unavailable/i)).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /annual leave/i })).not.toBeInTheDocument();
  });
});

import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { LeaveStatsCards } from "./LeaveStatsCards";
import { currentBusinessYear } from "@/lib/date-format-utils";
import type { LeaveBalance } from "@/types";

const CURRENT_YEAR = currentBusinessYear();

vi.mock("@/components/ui/AnimatedNumber", () => ({
  AnimatedNumber: ({ value, suffix }: any) => (
    <span>
      {value}
      {suffix}
    </span>
  ),
}));

describe("LeaveStatsCards", () => {
  it("renders counts and balances", () => {
    const balances: LeaveBalance[] = [
      {
        leave_type: "vacation",
        year: CURRENT_YEAR,
        used_days: 5,
        effective_available_days: 10,
        is_carry_over: false,
      },
      {
        leave_type: "vacation",
        year: CURRENT_YEAR - 1,
        used_days: 3,
        effective_available_days: 0,
        is_carry_over: true,
      },
    ] as LeaveBalance[];
    render(
      <LeaveStatsCards pendingCount={2} approvedCount={4} balances={balances} isLoading={false} />
    );
    expect(screen.getByText("2")).toBeInTheDocument();
    expect(screen.getByText("4")).toBeInTheDocument();
    expect(screen.getByText("10d")).toBeInTheDocument();
    expect(screen.getByText("8d")).toBeInTheDocument();
  });

  it("uses two columns on phones and tablets and four only on wide screens", () => {
    const { container } = render(
      <LeaveStatsCards pendingCount={1} approvedCount={1} balances={[]} isLoading={false} />
    );
    const grid = container.firstElementChild as HTMLElement;
    expect(grid).toHaveClass("grid-cols-2", "lg:grid-cols-4");
    expect(grid).not.toHaveClass("md:grid-cols-4");
  });

  it("wraps every icon in a tone well", () => {
    const { container } = render(
      <LeaveStatsCards pendingCount={2} approvedCount={4} balances={[]} isLoading={false} />
    );

    expect(container.querySelectorAll('[class*="bg-tone-"]').length).toBeGreaterThanOrEqual(4);
  });

  it("renders loading state", () => {
    render(
      <LeaveStatsCards pendingCount={0} approvedCount={0} balances={undefined} isLoading={true} />
    );
    expect(screen.getAllByText("...").length).toBeGreaterThanOrEqual(4);
  });

  it("renders stat values with tabular-nums", () => {
    const { container } = render(
      <LeaveStatsCards pendingCount={2} approvedCount={4} balances={[]} isLoading={false} />
    );

    expect(container.querySelectorAll(".tabular-nums").length).toBeGreaterThanOrEqual(4);
  });

  it("renders no progress bars for the Employee-flavored card (default)", () => {
    const { container } = render(
      <LeaveStatsCards pendingCount={2} approvedCount={6} balances={[]} isLoading={false} />
    );
    expect(container.querySelectorAll('[data-testid="stat-card-progress-fill"]')).toHaveLength(0);
  });

  it("renders TL-flavored progress bars with mockup-matching ratios when isTeamLeader", () => {
    const balances: LeaveBalance[] = [
      {
        leave_type: "vacation",
        year: CURRENT_YEAR,
        used_days: 5,
        total_days: 22,
        effective_available_days: 16,
        is_carry_over: false,
      },
    ] as LeaveBalance[];
    const { container } = render(
      <LeaveStatsCards
        isTeamLeader
        pendingCount={2}
        approvedCount={6}
        balances={balances}
        isLoading={false}
      />
    );

    const fills = container.querySelectorAll('[data-testid="stat-card-progress-fill"]');
    expect(fills).toHaveLength(4);
    expect((fills[0] as HTMLElement).style.width).toBe("25%"); // pending / (pending + approved)
    expect((fills[1] as HTMLElement).style.width).toBe("75%"); // approved / (pending + approved)
    expect((fills[2] as HTMLElement).style.width).toBe("73%"); // available / total_days
    expect((fills[3] as HTMLElement).style.width).toBe("23%"); // used / total_days
  });

  it("displays live accrued balance (plus carry-over) instead of full-year entitlement when available", () => {
    const balances: LeaveBalance[] = [
      {
        leave_type: "vacation",
        year: CURRENT_YEAR,
        used_days: 12,
        total_days: 20,
        effective_available_days: 8,
        accrued_days: 18,
        live_accrued_balance: 6,
        is_carry_over: false,
      },
      {
        leave_type: "vacation",
        year: CURRENT_YEAR - 1,
        used_days: 0,
        total_days: 2,
        effective_available_days: 2,
        is_carry_over: true,
      },
    ] as LeaveBalance[];

    render(
      <LeaveStatsCards pendingCount={0} approvedCount={3} balances={balances} isLoading={false} />
    );
    expect(screen.getByText("8d")).toBeInTheDocument();
    expect(screen.getByText("12d")).toBeInTheDocument();
  });

  it("ignores future-year balance rows returned first by -year ordering", () => {
    const balances: LeaveBalance[] = [
      {
        leave_type: "vacation",
        year: CURRENT_YEAR + 1,
        used_days: 0,
        total_days: 22,
        effective_available_days: 22,
        is_carry_over: false,
      },
      {
        leave_type: "vacation",
        year: CURRENT_YEAR,
        used_days: 9,
        total_days: 22,
        effective_available_days: 13,
        is_carry_over: false,
      },
    ] as LeaveBalance[];

    render(
      <LeaveStatsCards pendingCount={0} approvedCount={2} balances={balances} isLoading={false} />
    );
    expect(screen.getByText("13d")).toBeInTheDocument();
    expect(screen.getByText("9d")).toBeInTheDocument();
    expect(screen.queryByText("22d")).not.toBeInTheDocument();
  });
});

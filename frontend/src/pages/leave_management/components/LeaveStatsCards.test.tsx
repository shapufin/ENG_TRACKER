import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { LeaveStatsCards } from "./LeaveStatsCards";
import { currentBusinessYear } from "@/lib/date-format-utils";
import type { LeaveBalance } from "@/types";

const CURRENT_YEAR = currentBusinessYear();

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

  it("is one strip, two figures across on a phone", () => {
    render(<LeaveStatsCards pendingCount={1} approvedCount={1} balances={[]} isLoading={false} />);
    const strip = screen.getByRole("region", { name: "Leave summary" });
    expect(strip.firstElementChild).toHaveClass("grid-cols-2", "lg:grid-cols-4");
  });

  it("flags pending requests only when there are some", () => {
    const { rerender } = render(
      <LeaveStatsCards pendingCount={2} approvedCount={4} balances={[]} isLoading={false} />
    );
    expect(screen.getByText("Action needed")).toBeInTheDocument();
    rerender(
      <LeaveStatsCards pendingCount={0} approvedCount={4} balances={[]} isLoading={false} />
    );
    expect(screen.queryByText("Action needed")).not.toBeInTheDocument();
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

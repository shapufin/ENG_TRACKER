import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { PersonalDashboardStats } from "./PersonalDashboardStats";

describe("PersonalDashboardStats", () => {
  it("shows scoped personal metrics without a System Status card", () => {
    const { container } = render(
      <PersonalDashboardStats
        personalOvertimeHours={4.5}
        personalStandbyHours={2}
        vacationBalanceDays={3}
      />
    );

    expect(screen.getByText("Overtime Hours")).toBeInTheDocument();
    expect(screen.getAllByText("This period")).toHaveLength(2);
    expect(screen.queryByText("System Status")).not.toBeInTheDocument();
    expect(screen.queryByText("alice")).not.toBeInTheDocument();
    expect(container.querySelectorAll(".tabular-nums").length).toBeGreaterThanOrEqual(3);
    expect(container.querySelector(".bg-linear-to-br")).toBeNull();
    expect(container.querySelector('[class*="bg-card/50"]')).toBeNull();
  });

  it("lays three summary cards out without an orphan card on phones", () => {
    render(
      <PersonalDashboardStats
        personalOvertimeHours={0}
        personalStandbyHours={0}
        vacationBalanceDays={0}
      />
    );

    const grid = document.body.querySelector(".grid.grid-cols-2");
    expect(grid).not.toBeNull();
    const classNames = grid?.getAttribute("class") ?? "";
    expect(classNames).toContain("sm:grid-cols-3");
    expect(classNames).not.toContain("lg:grid-cols-4");
    expect(screen.queryByText("System Status")).not.toBeInTheDocument();
  });

  it("keeps only the three period summary cards", () => {
    const { container } = render(
      <PersonalDashboardStats
        personalOvertimeHours={0}
        personalStandbyHours={0}
        vacationBalanceDays={0}
      />
    );

    const grid = container.firstElementChild;
    expect(grid).toHaveClass("grid-cols-2", "sm:grid-cols-3");
    expect(grid).not.toHaveClass("lg:grid-cols-4");
    expect(container.querySelectorAll('[data-testid="stat-card-footer"]')).toHaveLength(3);
  });

  it("renders footer strips with real tracked values", () => {
    const { container } = render(
      <PersonalDashboardStats
        personalOvertimeHours={4.5}
        personalStandbyHours={2}
        vacationBalanceDays={3}
      />
    );

    const footers = container.querySelectorAll('[data-testid="stat-card-footer"]');
    expect(footers).toHaveLength(3);
    expect(screen.getByText("4.5h tracked")).toBeInTheDocument();
    expect(screen.getByText("2h tracked")).toBeInTheDocument();
    expect(screen.getByText("3d left")).toBeInTheDocument();
  });
});

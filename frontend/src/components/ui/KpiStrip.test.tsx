import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { KpiStrip, type KpiStripItem } from "./KpiStrip";
import { LAYOUT_ID } from "@/lib/motion";

describe("KpiStrip", () => {
  const baseItems: KpiStripItem[] = [
    {
      id: "teams",
      label: "Teams",
      value: "3",
      subtext: "18 members",
      active: true,
      activeTag: "Viewing",
      idleTag: "Show",
    },
    {
      id: "vacation",
      label: "Vacation Left",
      value: "42.5",
      unit: "d",
      tone: "success",
      subtext: "2.4 avg / member",
      active: false,
      activeTag: "Active",
      idleTag: "Filter",
    },
    {
      id: "overtime",
      label: "Overtime",
      value: "14.0",
      unit: "h",
      tone: "warning",
    },
    {
      id: "standby",
      label: "Standby",
      value: "8.0",
      unit: "h",
      tone: "danger",
    },
  ];

  it("renders static segments when onClick is omitted and buttons when onClick is provided", () => {
    const onSelect = vi.fn();
    const items = baseItems.map((item, idx) => (idx === 1 ? { ...item, onClick: onSelect } : item));

    render(
      <KpiStrip items={items} ariaLabel="Team KPIs" layoutId={LAYOUT_ID.teamOverviewKpiBar} />
    );

    expect(screen.getByRole("region", { name: "Team KPIs" })).toBeInTheDocument();
    expect(screen.getByText("Viewing")).toBeInTheDocument();
    expect(screen.getByText("Filter")).toBeInTheDocument();
    expect(screen.getByText("42.5")).toHaveClass("text-tone-success-text");
    expect(screen.getByText("14.0")).toHaveClass("text-tone-warning-text");
    expect(screen.getByText("8.0")).toHaveClass("text-tone-danger-text");

    const btn = screen.getByRole("button", { name: /Vacation Left/i });
    expect(btn).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(btn);
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it("sets aria-pressed=true and renders the active bottom bar on the active item", () => {
    const onSelect = vi.fn();
    const { container } = render(
      <KpiStrip
        items={[
          {
            id: "a",
            label: "Alpha",
            value: "10",
            active: true,
            onClick: onSelect,
          },
          {
            id: "b",
            label: "Beta",
            value: "20",
            active: false,
            onClick: onSelect,
          },
        ]}
        layoutId={LAYOUT_ID.teamOverviewKpiBar}
      />
    );

    expect(screen.getByRole("button", { name: /Alpha/i })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /Beta/i })).toHaveAttribute("aria-pressed", "false");
    const activeBars = container.querySelectorAll('span[aria-hidden="true"]');
    expect(activeBars).toHaveLength(1);
    expect(activeBars[0].className).toContain("bg-primary");
  });

  it("isolates sliding layoutId to items with slidingIndicator !== false when multiple items are active simultaneously", () => {
    const { container } = render(
      <KpiStrip
        items={[
          {
            id: "teams",
            label: "Teams",
            value: "2",
            active: true,
            slidingIndicator: false,
            onClick: vi.fn(),
          },
          {
            id: "overtime",
            label: "Overtime",
            value: "12.5",
            active: true,
            slidingIndicator: true,
            onClick: vi.fn(),
          },
          {
            id: "leave",
            label: "Leave",
            value: "5.0",
            active: false,
            slidingIndicator: true,
            onClick: vi.fn(),
          },
        ]}
        layoutId={LAYOUT_ID.teamOverviewKpiBar}
      />
    );

    // Both are active and have aria-pressed="true"
    expect(screen.getByRole("button", { name: /Teams/i })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /Overtime/i })).toHaveAttribute(
      "aria-pressed",
      "true"
    );

    // Two active indicator bars exist in total
    const activeBars = container.querySelectorAll('span[aria-hidden="true"]');
    expect(activeBars).toHaveLength(2);

    // Only the category item (Overtime) has the sliding indicator, preventing duplicate layoutId conflicts
    const slidingIndicators = container.querySelectorAll('[data-sliding-indicator="true"]');
    expect(slidingIndicators).toHaveLength(1);

    const staticIndicators = container.querySelectorAll('[data-sliding-indicator="false"]');
    expect(staticIndicators).toHaveLength(1);
  });

  it("shows a 12px label over a 26px mono figure", () => {
    render(<KpiStrip items={[{ id: "a", label: "Teams", value: "3" }]} />);
    expect(screen.getByText("Teams")).toHaveClass("text-xs");
    expect(screen.getByText("3")).toHaveClass("text-kpi", "font-mono", "tabular-nums");
  });

  it("renders a cell with its own content and can sit two across on a phone", () => {
    render(
      <KpiStrip
        ariaLabel="Figures"
        phoneColumns={2}
        items={[{ id: "mix", content: <span>Route mix</span> }]}
      />
    );
    const cell = screen.getByText("Route mix").parentElement!;
    expect(cell).toHaveClass("px-5", "py-4");
    expect(cell.parentElement).toHaveClass("grid-cols-2");
  });

  it("colours an idle tag only when asked", () => {
    render(
      <KpiStrip
        items={[
          {
            id: "a",
            label: "A",
            value: "1",
            tone: "success",
            idleTag: "2 approved",
            toneTag: true,
          },
        ]}
      />
    );
    expect(screen.getByText("2 approved")).toHaveClass("text-tone-success-text");
  });

  it("leaves no empty column when there are three figures", () => {
    const items: KpiStripItem[] = ["a", "b", "c"].map((id) => ({ id, label: id, value: "1" }));
    const { container } = render(<KpiStrip items={items} />);
    expect(container.querySelector(".grid")).toHaveClass("lg:grid-cols-3");
  });

  it("lets a long figure shrink to its cell instead of overflowing it", () => {
    render(<KpiStrip items={[{ id: "a", label: "A", value: "1,234,567,890.12" }]} />);
    // Money wraps rather than being clipped; a `truncate` child still ellipsizes.
    expect(screen.getByText("1,234,567,890.12")).toHaveClass("min-w-0", "wrap-anywhere");
  });
});

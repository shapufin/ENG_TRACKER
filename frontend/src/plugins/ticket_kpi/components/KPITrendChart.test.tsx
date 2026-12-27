import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { KPITrendChart } from "./KPITrendChart";

vi.mock("recharts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("recharts")>();
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: React.ReactNode }) => (
      <div style={{ width: 300, height: 300 }}>{children}</div>
    ),
    // jsdom has no layout, so a click on the plot reports April.
    ComposedChart: (props: { onClick?: (state: { activeLabel: string }) => void }) => (
      <div data-testid="plot" onClick={() => props.onClick?.({ activeLabel: "2026-04" })} />
    ),
  };
});

const data = [
  { month: "Jan", tickets: 10, avgHours: 2 },
  { month: "Feb", tickets: 15, avgHours: 3 },
];

describe("KPITrendChart", () => {
  it("renders title and chart", () => {
    const { container } = render(<KPITrendChart title="Trend" data={data} gradientId="myGrad" />);
    expect(screen.getByText("Trend")).toBeInTheDocument();
    expect(screen.queryByText("Trend data")).toBeNull();
    expect(container.querySelector('[class*="h-80"]')).toBeInTheDocument();
  });

  it("gives screen readers the resolution times too, and skips empty months", () => {
    const { container } = render(
      <KPITrendChart
        title="T"
        data={[
          { month: "2026-04", tickets: 4, avgHours: null, p50: 5.25, p90: 20 },
          { month: "2026-05", tickets: 0, avgHours: null, p50: null, p90: null },
        ]}
      />
    );
    const text = container.querySelector(".sr-only")?.textContent;
    expect(text).toBe(
      "Apr '26: 4 tickets, median 5.3 hours, slowest 10% 20 hours. May '26: 0 tickets"
    );
  });

  it("renders empty chart", () => {
    render(<KPITrendChart title="Empty" data={[]} />);
    expect(screen.getByText("Empty")).toBeInTheDocument();
  });
  it("offers the same trend data as a keyboard-accessible disclosure when opted in", () => {
    const { container } = render(
      <KPITrendChart
        title="Trend"
        data={[{ month: "2026-04", tickets: 4, avgHours: 2 }]}
        showValues
      />
    );
    const toggle = screen.getByText("Trend data", { selector: "summary" });
    const summary = "Apr '26: 4 tickets, average 2 hours";
    expect(toggle.closest("details")).toHaveTextContent(summary);
    expect(container.querySelector("p.sr-only")).toHaveTextContent(summary);
  });

  it("toggles each series with a pressed state", () => {
    render(<KPITrendChart title="Trend" data={data} />);
    const tickets = screen.getByRole("button", { name: "Tickets" });
    expect(tickets).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(tickets);
    expect(tickets).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "Average hours" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
  });

  it("reads out SLA for months that have it", () => {
    const { container } = render(
      <KPITrendChart
        title="T"
        data={[
          { month: "2026-04", tickets: 4, avgHours: 2, slaPct: 92.5 },
          { month: "2026-05", tickets: 0, avgHours: null, slaPct: null },
        ]}
      />
    );
    expect(container.querySelector(".sr-only")?.textContent).toBe(
      "Apr '26: 4 tickets, average 2 hours, SLA 92.5%. May '26: 0 tickets"
    );
  });

  it("selects the clicked month", () => {
    const onSelectMonth = vi.fn();
    render(<KPITrendChart title="T" data={data} onSelectMonth={onSelectMonth} />);
    fireEvent.click(screen.getByTestId("plot"));
    expect(onSelectMonth).toHaveBeenCalledExactlyOnceWith("2026-04");
  });
});

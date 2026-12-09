import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ChartContainer } from "@/components/visualization/chart";
import { PrintChartContext, usePrintChart } from "./printMode";
import { Line } from "recharts";

vi.mock("recharts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("recharts")>()),
  ResponsiveContainer: () => <div data-testid="responsive" />,
  Line: ({ isAnimationActive }: { isAnimationActive?: boolean }) => (
    <div data-testid="series" data-animated={isAnimationActive} />
  ),
}));

function Chart({
  width,
  height,
  children,
}: {
  width?: number;
  height?: number;
  children?: React.ReactNode;
}) {
  const { isAnimationActive } = usePrintChart();
  return (
    <div
      data-testid="chart"
      data-width={width}
      data-height={height}
      data-animated={isAnimationActive}
    >
      {children}
    </div>
  );
}

it("provides fixed dimensions and disables animations for print charts", () => {
  render(
    <PrintChartContext.Provider
      value={{ isPrintMode: true, width: 640, height: 260, isAnimationActive: false }}
    >
      <ChartContainer config={{}}>
        <Chart>
          <Line isAnimationActive />
        </Chart>
      </ChartContainer>
    </PrintChartContext.Provider>
  );

  expect(screen.getByTestId("chart")).toHaveAttribute("data-width", "640");
  expect(screen.getByTestId("chart")).toHaveAttribute("data-height", "260");
  expect(screen.getByTestId("chart")).toHaveAttribute("data-animated", "false");
  expect(screen.getByTestId("series")).toHaveAttribute("data-animated", "false");
  expect(screen.queryByTestId("responsive")).not.toBeInTheDocument();
});

it("preserves responsive charts outside the print context", () => {
  render(
    <ChartContainer config={{}}>
      <Chart />
    </ChartContainer>
  );
  expect(screen.getByTestId("responsive")).toBeInTheDocument();
});

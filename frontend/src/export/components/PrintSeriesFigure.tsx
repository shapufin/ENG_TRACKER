import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  XAxis,
  YAxis,
} from "recharts";
import {
  ChartContainer,
  ChartLegendContent,
  type ChartConfig,
} from "@/components/visualization/chart";
import { PrintChartFigure } from "./PrintChartFigure";

type Series = {
  key: string;
  label: string;
  color: number;
  bar?: boolean;
  stack?: string;
  dashed?: boolean;
  axis?: "secondary";
};

const TICK_CHAR_PX = 7;
const TICK_PADDING_PX = 12;
const MIN_AXIS_WIDTH = 40;

// Wide enough for the longest tick label, so a 4+ digit total is never clipped.
function axisWidth(
  data: object[],
  series: Series[],
  extra: number[] = [],
  percent?: boolean
): number {
  if (percent) return MIN_AXIS_WIDTH;
  const stacks = new Map<string, number>();
  let max = Math.max(0, ...extra);
  for (const row of data as Record<string, unknown>[]) {
    stacks.clear();
    for (const { key, stack } of series) {
      const value = Number(row[key]);
      if (!Number.isFinite(value)) continue;
      if (stack) stacks.set(stack, (stacks.get(stack) ?? 0) + value);
      else max = Math.max(max, value);
    }
    for (const total of stacks.values()) max = Math.max(max, total);
  }
  // Recharts rounds the domain up, so measure one digit more than the data maximum.
  const longest = String(Math.ceil(max)).length + 1;
  return Math.max(MIN_AXIS_WIDTH, longest * TICK_CHAR_PX + TICK_PADDING_PX);
}

export function PrintSeriesFigure({
  title,
  subtitle,
  data,
  category,
  series,
  formatCategory,
  benchmarks = [],
  percent,
  integer,
}: {
  title: string;
  subtitle?: string;
  data: object[];
  category: string;
  series: Series[];
  formatCategory?: (value: string) => string;
  benchmarks?: { value: number; label: string }[];
  percent?: boolean;
  integer?: boolean;
}) {
  const config: ChartConfig = Object.fromEntries(
    series.map(({ key, label, color }) => [key, { label, color: `hsl(var(--chart-${color}))` }])
  );

  const primarySeries = series.filter(({ axis }) => axis !== "secondary");
  const secondarySeries = series.filter(({ axis }) => axis === "secondary");
  const primaryWidth = axisWidth(
    data,
    primarySeries,
    benchmarks.map(({ value }) => value),
    percent
  );
  const secondaryWidth = axisWidth(data, secondarySeries);

  return (
    <PrintChartFigure title={title} subtitle={subtitle} height={215}>
      <ChartContainer config={config}>
        <ComposedChart data={data} margin={{ top: 12, right: 16, bottom: 2, left: 2 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey={category} tickFormatter={formatCategory} tickLine={false} />
          <YAxis
            yAxisId="primary"
            width={primaryWidth}
            allowDecimals={!integer}
            domain={percent ? [0, 100] : [0, "auto"]}
          />
          {series.some(({ axis }) => axis === "secondary") && (
            <YAxis yAxisId="secondary" orientation="right" width={secondaryWidth} />
          )}
          <Legend content={<ChartLegendContent />} />
          {benchmarks.map(({ value, label }) => (
            <ReferenceLine
              key={value}
              yAxisId="primary"
              y={value}
              label={{ value: label, position: "insideTopRight" }}
              stroke="hsl(var(--muted-foreground))"
              strokeDasharray="4 4"
            />
          ))}
          {series.map(({ key, label, bar, stack, dashed, axis }) =>
            bar ? (
              <Bar
                key={key}
                dataKey={key}
                name={label}
                yAxisId={axis ?? "primary"}
                maxBarSize={36}
                stackId={stack}
                fill={`var(--color-${key})`}
              />
            ) : (
              <Line
                key={key}
                dataKey={key}
                name={label}
                yAxisId={axis ?? "primary"}
                type="linear"
                stroke={`var(--color-${key})`}
                strokeWidth={2}
                strokeDasharray={dashed ? "4 4" : undefined}
                dot={{ r: 2.5 }}
              />
            )
          )}
        </ComposedChart>
      </ChartContainer>
    </PrintChartFigure>
  );
}

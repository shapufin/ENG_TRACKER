import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ReferenceLine,
  XAxis,
  YAxis,
} from "recharts";
import { ChartContainer } from "@/components/visualization/chart";
import { PrintChartFigure } from "./PrintChartFigure";

export function PrintHorizontalBars({
  title,
  rows,
  percent,
  benchmark,
}: {
  title: string;
  rows: { label: string; value: number | null; color?: "warning" | "danger" }[];
  percent?: boolean;
  benchmark?: number;
}) {
  const data = rows.map((row) => ({
    ...row,
    tick: row.label.length > 48 ? `${row.label.slice(0, 47)}…` : row.label,
  }));
  const axisWidth = 18 + Math.max(...data.map(({ tick }) => tick.length), 0) * 6;
  return (
    <PrintChartFigure title={title} height={Math.max(144, 32 * rows.length + 40)}>
      <ChartContainer config={{ value: { color: "hsl(var(--chart-1))" } }}>
        <BarChart data={data} layout="vertical" margin={{ right: 62 }}>
          <CartesianGrid horizontal={false} />
          <XAxis
            type="number"
            allowDecimals={false}
            domain={percent ? [0, 100] : [0, (max: number) => Math.max(1, max)]}
            tickFormatter={percent ? (value) => `${value}%` : undefined}
          />
          <YAxis type="category" dataKey="tick" width={axisWidth} tickLine={false} interval={0} />
          {benchmark !== undefined && (
            <ReferenceLine
              x={benchmark}
              stroke="hsl(var(--muted-foreground))"
              strokeDasharray="4 4"
            />
          )}
          <Bar dataKey="value" fill="var(--color-value)" maxBarSize={22}>
            {data.map((row, index) => (
              <Cell
                key={index}
                fill={row.color ? `hsl(var(--tone-${row.color}-text))` : "var(--color-value)"}
              />
            ))}
            <LabelList
              dataKey="value"
              position="right"
              formatter={(value) => (percent && value != null ? `${value}%` : value)}
            />
          </Bar>
        </BarChart>
      </ChartContainer>
      {data.some(({ value }) => value === null) && (
        <p>
          No data for{" "}
          {data
            .filter(({ value }) => value === null)
            .map(({ label }) => label)
            .join(", ")}
          .
        </p>
      )}
    </PrintChartFigure>
  );
}

import { formatMonthTick } from "@/lib/monthOptions";

export interface ScorecardTrendPoint {
  month: string;
  value: number | null;
}

interface ScorecardTrendPlotProps {
  label: string;
  points: ScorecardTrendPoint[];
  maximum: number;
  unit?: string;
}

/** Fixed SVG coordinates keep the plot independent of hidden tab and resize measurements. */
export function ScorecardTrendPlot({ label, points, maximum, unit = "" }: ScorecardTrendPlotProps) {
  const x = (index: number) => 5 + index * (290 / Math.max(1, points.length - 1));
  const y = (value: number) => 58 - (52 * value) / maximum;
  return (
    <figure className="mt-3 min-w-0">
      <svg
        role="img"
        aria-label={label}
        viewBox="0 0 300 64"
        width="300"
        height="64"
        className="text-primary block h-16 w-full"
      >
        <line x1="0" x2="300" y1="58" y2="58" className="stroke-border" />
        {points.map(({ month, value }, index) => {
          if (value === null) return null;
          const previous = points[index - 1]?.value;
          return (
            <g key={month}>
              {previous != null && (
                <path
                  d={`M ${x(index - 1)} ${y(previous)} L ${x(index)} ${y(value)}`}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  vectorEffect="non-scaling-stroke"
                />
              )}
              <circle cx={x(index)} cy={y(value)} r="2.5" fill="currentColor" />
            </g>
          );
        })}
      </svg>
      <ul className="text-muted-foreground grid grid-cols-3 gap-2 text-xs tabular-nums sm:grid-cols-6">
        {points.map(({ month, value }) => (
          <li key={month}>
            <span className="sr-only">
              {formatMonthTick(month)}: {value == null ? "No data" : value + unit}
            </span>
            <span aria-hidden="true" className="block">
              {formatMonthTick(month)}
            </span>
            <span aria-hidden="true" className="text-foreground block font-medium">
              {value == null ? "—" : value + unit}
            </span>
          </li>
        ))}
      </ul>
    </figure>
  );
}

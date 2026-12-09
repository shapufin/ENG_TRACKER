import { cn } from "@/lib/utils";
import type { Tone } from "@/components/ui/tone";

export interface MiniSparklineProps {
  values: number[];
  width?: number;
  height?: number;
  tone?: Tone;
  ariaLabel?: string;
  className?: string;
}

/** Inline SVG trend sparkline with semantic tone wash and endpoint dot. */
export function MiniSparkline({
  values,
  width = 112,
  height = 30,
  tone = "success",
  ariaLabel = "Trend sparkline",
  className,
}: MiniSparklineProps) {
  if (values.length < 2) return null;

  const min = Math.min(...values) - 0.3;
  const max = Math.max(...values) + 0.2;
  const range = Math.max(0.1, max - min);
  const padY = 4;
  const plotH = height - padY * 2;
  const stepX = width / (values.length - 1);

  const points = values.map((v, idx) => ({
    x: idx * stepX,
    y: padY + plotH - ((v - min) / range) * plotH,
  }));

  const lineD = points
    .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(" ");
  const areaD = `${lineD} L ${width} ${height} L 0 ${height} Z`;
  const last = points[points.length - 1];
  const stroke = `hsl(var(--tone-${tone}-text))`;
  const fill = `hsl(var(--tone-${tone}-text) / 0.14)`;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={cn("shrink-0 overflow-visible", className)}
      role="img"
      aria-label={ariaLabel}
    >
      <path d={areaD} fill={fill} />
      <path
        d={lineD}
        fill="none"
        stroke={stroke}
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx={last.x} cy={last.y} r={2.5} fill={stroke} />
    </svg>
  );
}

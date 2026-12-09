import type { Tone } from "@/components/ui/tone";

export interface DonutSegment {
  label: string;
  value: number;
  tone: Tone;
}

export interface DonutBreakdownProps {
  segments: DonutSegment[];
  centerValue: string | number;
  centerSublabel?: string;
  ariaLabel?: string;
  size?: number;
  strokeWidth?: number;
}

/** Multi-segment inline SVG donut chart using semantic tone tokens. */
export function DonutBreakdown({
  segments,
  centerValue,
  centerSublabel,
  ariaLabel = "Breakdown donut chart",
  size = 88,
  strokeWidth = 10,
}: DonutBreakdownProps) {
  const total = Math.max(
    1,
    segments.reduce((sum, seg) => sum + seg.value, 0)
  );
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const arcSegments = segments
    .filter((seg) => seg.value > 0)
    .reduce<
      Array<{
        label: string;
        tone: Tone;
        dashArray: string;
        dashOffset: number;
        endFraction: number;
      }>
    >((acc, seg) => {
      const startFraction = acc.length > 0 ? acc[acc.length - 1].endFraction : 0;
      const frac = seg.value / total;
      const segLen = frac * circumference;
      acc.push({
        label: seg.label,
        tone: seg.tone,
        dashArray: `${Math.max(0, segLen - 1.5)} ${circumference}`,
        dashOffset: -startFraction * circumference,
        endFraction: startFraction + frac,
      });
      return acc;
    }, []);

  return (
    <div
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="-rotate-90"
        role="img"
        aria-label={ariaLabel}
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="hsl(var(--border))"
          strokeWidth={strokeWidth}
        />
        {arcSegments.map((seg) => (
          <circle
            key={seg.label}
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={`hsl(var(--tone-${seg.tone}-text))`}
            strokeWidth={strokeWidth}
            strokeDasharray={seg.dashArray}
            strokeDashoffset={seg.dashOffset}
            className="transition-all duration-500 ease-out motion-reduce:transition-none"
          />
        ))}
      </svg>
      <div className="absolute flex flex-col items-center justify-center text-center leading-none">
        <span className="text-foreground text-base font-bold tabular-nums">{centerValue}</span>
        {centerSublabel && (
          <span className="text-muted-foreground mt-0.5 text-xs font-medium">{centerSublabel}</span>
        )}
      </div>
    </div>
  );
}

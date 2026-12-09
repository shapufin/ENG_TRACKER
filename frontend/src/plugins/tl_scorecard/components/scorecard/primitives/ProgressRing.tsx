import { cn } from "@/lib/utils";
import type { Tone } from "@/components/ui/tone";

export interface ProgressRingProps {
  percent: number;
  size?: number;
  strokeWidth?: number;
  tone?: Tone;
  label?: string;
  ariaLabel?: string;
  className?: string;
}

/** Inline SVG circular progress ring using semantic tone tokens. */
export function ProgressRing({
  percent,
  size = 48,
  strokeWidth = 4,
  tone = "success",
  label,
  ariaLabel,
  className,
}: ProgressRingProps) {
  const clamped = Math.max(0, Math.min(100, percent));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - clamped / 100);
  const accessibleName = ariaLabel ?? `${Math.round(clamped)}%`;

  return (
    <div
      className={cn("relative inline-flex shrink-0 items-center justify-center", className)}
      style={{ width: size, height: size }}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="-rotate-90"
        role="img"
        aria-label={accessibleName}
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="hsl(var(--border))"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={`hsl(var(--tone-${tone}-text))`}
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          strokeLinecap="round"
          className="transition-[stroke-dashoffset] duration-500 ease-out motion-reduce:transition-none"
        />
      </svg>
      {label !== undefined && (
        <span className="text-foreground absolute text-xs leading-none font-semibold tabular-nums">
          {label}
        </span>
      )}
    </div>
  );
}

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { hoverLiftClass } from "@/lib/motion";
import { type Tone, toneSurfaceClass, toneTextClass } from "@/components/ui/tone";
import { IconWell, SCORECARD_CARD_CLASS } from "./IconWell";

export interface MetricTileProps {
  label: string;
  /** `null` renders a masked em-dash (`—`) for HBPR-redacted figures. */
  value: string | number | null;
  subtext?: string;
  secondaryLine?: string;
  icon?: ReactNode;
  tone?: Tone;
  badge?: string;
  trailing?: ReactNode;
  onClick?: () => void;
  className?: string;
}

/**
 * Executive KPI tile scoped to the TL Scorecard plugin.
 * Supports masked `null` values (`—`), optional trailing ring/sparkline,
 * and optional interactive click surface.
 */
export function MetricTile({
  label,
  value,
  subtext,
  secondaryLine,
  icon,
  tone = "neutral",
  badge,
  trailing,
  onClick,
  className,
}: MetricTileProps) {
  const displayValue = value === null ? "—" : value;
  const content = (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center gap-2">
          {icon && <IconWell tone={tone}>{icon}</IconWell>}
          <span className="text-muted-foreground truncate text-xs font-medium">{label}</span>
        </div>
        <div className="flex items-baseline gap-2 pt-0.5">
          <span
            className={cn(
              "text-xl leading-none font-bold tracking-tight tabular-nums",
              value === null ? "text-muted-foreground" : "text-foreground"
            )}
          >
            {displayValue}
          </span>
          {badge && (
            <span
              className={cn(
                "inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium",
                toneSurfaceClass[tone]
              )}
            >
              {badge}
            </span>
          )}
        </div>
        {subtext && <p className="text-muted-foreground text-xs">{subtext}</p>}
        {secondaryLine && (
          <p className={cn("text-xs font-medium", toneTextClass[tone])}>{secondaryLine}</p>
        )}
      </div>
      {trailing && <div className="shrink-0">{trailing}</div>}
    </div>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={cn(
          SCORECARD_CARD_CLASS,
          hoverLiftClass,
          "focus-visible:ring-ring w-full p-4 text-left focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none",
          className
        )}
      >
        {content}
      </button>
    );
  }

  return <div className={cn(SCORECARD_CARD_CLASS, "p-4", className)}>{content}</div>;
}

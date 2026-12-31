import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { hoverLiftClass } from "@/lib/motion";
import { type Tone, toneTextClass } from "@/components/ui/tone";
import { IconWell, SCORECARD_CARD_CLASS } from "./IconWell";

export interface MetricTileProps {
  label: string;
  /** `null` renders a masked em-dash (`—`) for HBPR-redacted figures. */
  value: string | number | null;
  subtext?: string;
  secondaryLine?: string;
  /** Neutral muted caption rendered below subtext (unlike tone-coloured secondaryLine). */
  caption?: string;
  icon?: ReactNode;
  tone?: Tone;
  /** The span the figure counts ("this month"), as muted text under it. */
  period?: string;
  /** No card of its own: a cell of a divided strip inside another surface. */
  flat?: boolean;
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
  caption,
  icon,
  tone = "neutral",
  period,
  flat = false,
  trailing,
  onClick,
  className,
}: MetricTileProps) {
  const displayValue = value === null ? "—" : value;
  const content = (
    <div className="flex items-start justify-between gap-2.5">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-start gap-2">
          {icon && <IconWell tone={tone}>{icon}</IconWell>}
          <span className="text-muted-foreground min-w-0 flex-1 pt-0.5 text-xs leading-snug font-medium break-words">
            {label}
          </span>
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
        </div>
        {period && <p className="text-muted-foreground text-xs">{period}</p>}
        {subtext && <p className="text-muted-foreground text-xs">{subtext}</p>}
        {secondaryLine && (
          <p className={cn("text-xs font-medium", toneTextClass[tone])}>{secondaryLine}</p>
        )}
        {caption && <p className="text-muted-foreground text-xs">{caption}</p>}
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
          flat
            ? "bg-card hover:bg-muted/40 cursor-pointer"
            : [SCORECARD_CARD_CLASS, hoverLiftClass],
          "focus-visible:ring-ring w-full p-3.5 text-left focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset sm:p-4",
          className
        )}
      >
        {content}
      </button>
    );
  }

  return (
    <div className={cn(flat ? "bg-card" : SCORECARD_CARD_CLASS, "p-3.5 sm:p-4", className)}>
      {content}
    </div>
  );
}

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { surface } from "@/components/ui/surface";
import { type Tone, toneSurfaceClass } from "@/components/ui/tone";

/** The shared card shell, for elements that cannot be a `Card`. */
export const SCORECARD_CARD_CLASS = `${surface.card} ${surface.cardRaised} text-card-foreground`;

/** Scoped exception (D2): tinted header strip inside a card. */
export const SCORECARD_TINTED_HEADER_CLASS = "border-b border-border bg-muted/50 px-4 py-2.5";

/** Scoped exception (D2): recessed sub-panel well inside a card. */
export const SCORECARD_WELL_CLASS = "rounded-lg border border-border bg-muted/50 p-3";

export interface IconWellProps {
  tone?: Tone;
  children: ReactNode;
  className?: string;
}

/** 28px semantic-tone icon badge for card headers and KPI tiles. */
export function IconWell({ tone = "neutral", children, className }: IconWellProps) {
  return (
    <span
      className={cn(
        "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border",
        toneSurfaceClass[tone],
        className
      )}
    >
      {children}
    </span>
  );
}

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { type Tone, toneSurfaceClass } from "@/components/ui/tone";

/** Card shell matching GlassCard elevation with crisp border. */
export const SCORECARD_CARD_CLASS =
  "rounded-xl border border-line-subtle bg-card text-card-foreground shadow-[var(--shadow-card)]";

/** Scoped exception (D2): tinted header strip inside a card. */
export const SCORECARD_TINTED_HEADER_CLASS = "border-b border-line-subtle bg-muted/50 px-4 py-2.5";

/** Scoped exception (D2): recessed sub-panel well inside a card. */
export const SCORECARD_WELL_CLASS = "rounded-lg border border-line-subtle bg-muted/50 p-3";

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

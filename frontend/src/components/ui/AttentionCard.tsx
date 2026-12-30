import React from "react";
import { Link } from "react-router-dom";
import type { LucideIcon } from "lucide-react";
import { toneTextClass, type Tone } from "@/components/ui/tone";
import { cn } from "@/lib/utils";

interface AttentionCardProps {
  icon: LucideIcon;
  category: string;
  title: string;
  hint: string;
  /** Null when the source could not be read: never shown as zero. */
  count: number | null;
  tone: Tone;
  /** A link tile when set; otherwise a button driven by `onClick`. */
  to?: string;
  pressed?: boolean;
  onClick?: () => void;
}

/** Signal cells in one frame, split by hairlines. */
export const AttentionGrid: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className,
}) => (
  <div
    className={cn(
      "bg-line-subtle border-line-subtle grid gap-px overflow-hidden rounded-lg border",
      className
    )}
  >
    {children}
  </div>
);

/** One compact signal tile: what, how many, and where selecting it leads. */
export const AttentionCard: React.FC<AttentionCardProps> = ({
  icon: Icon,
  category,
  title,
  hint,
  count,
  tone,
  to,
  pressed,
  onClick,
}) => {
  const className = cn(
    "focus-visible:ring-primary/40 flex h-full w-full items-start justify-between gap-2 p-3 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset",
    pressed ? "bg-muted ring-primary ring-2 ring-inset" : "bg-card hover:bg-muted"
  );
  const content = (
    <>
      <span className="min-w-0">
        <span
          className={cn(
            "flex items-center gap-1.5 text-xs font-medium",
            count ? toneTextClass[tone] : "text-muted-foreground"
          )}
        >
          <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {category}
        </span>
        <span className="text-foreground mt-1 block text-xs font-semibold">{title}</span>
        <span className="text-muted-foreground mt-0.5 block text-xs">{hint}</span>
      </span>
      <span
        className={cn(
          "font-mono text-lg font-semibold tabular-nums",
          count ? toneTextClass[tone] : "text-foreground"
        )}
      >
        {count ?? "—"}
      </span>
    </>
  );

  if (to) {
    return (
      <Link to={to} className={className}>
        {content}
      </Link>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={count === null}
      aria-pressed={pressed}
      className={className}
    >
      {content}
    </button>
  );
};

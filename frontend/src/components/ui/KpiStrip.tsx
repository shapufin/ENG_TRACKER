import React from "react";
import { motion } from "framer-motion";
import { GlassCard } from "@/components/ui/GlassCard";
import { toneFillClass, toneTextClass } from "@/components/ui/tone";
import { useMotionTransition } from "@/lib/motion";
import { cn } from "@/lib/utils";

export interface KpiStripItem {
  id: string;
  label: string;
  value: React.ReactNode;
  unit?: string;
  subtext?: React.ReactNode;
  /** Accessible name of a clickable figure, when the visible text is not enough. */
  ariaLabel?: string;
  tone?: "default" | "success" | "warning" | "danger";
  active?: boolean;
  activeTag?: string;
  idleTag?: string;
  /**
   * Whether this item participates in the sliding shared-element transition.
   * Set to `false` when an item (like a grouping toggle) can be active simultaneously
   * with category tabs, rendering a static indicator instead to prevent duplicate layoutId conflicts.
   * Defaults to `true`.
   */
  slidingIndicator?: boolean;
  /** Colour the tag by `tone` even when the item is not active. */
  toneTag?: boolean;
  onClick?: () => void;
}

/** A cell that draws itself (a mix bar with its own buttons), inside the shared frame. */
export interface KpiStripCustomItem {
  id: string;
  content: React.ReactNode;
}

export interface KpiStripProps {
  items: Array<KpiStripItem | KpiStripCustomItem>;
  /** 1 by default; 2 keeps four figures compact on a phone. */
  phoneColumns?: 1 | 2 | 3;
  /** Sits at the top of another card: no frame, subtext beside the figure. */
  embedded?: boolean;
  ariaLabel?: string;
  layoutId?: string;
  className?: string;
}

/** Unified 4-up KPI strip with optional interactive filter segments and shared-element active indicator. */
export const KpiStrip: React.FC<KpiStripProps> = ({
  items,
  ariaLabel,
  layoutId,
  className,
  phoneColumns = 1,
  embedded = false,
}) => {
  const springTransition = useMotionTransition({
    type: "spring",
    stiffness: 520,
    damping: 38,
  });

  const strip = (
    <section
      aria-label={ariaLabel}
      className={embedded ? cn("border-line-subtle border-b", className) : undefined}
    >
      <div
        className={cn(
          "divide-line-subtle grid divide-y lg:divide-x lg:divide-y-0",
          items.length === 3 ? "lg:grid-cols-3" : "lg:grid-cols-4",
          phoneColumns === 3
            ? "grid-cols-3 divide-x [&>*]:px-3 sm:[&>*]:px-5"
            : phoneColumns === 2
              ? "grid-cols-2 divide-x max-lg:[&>*:last-child:nth-child(odd)]:col-span-2"
              : "grid-cols-1 sm:grid-cols-2 sm:divide-y-0"
        )}
      >
        {items.map((item) => {
          if ("content" in item) {
            return (
              <div key={item.id} className="flex flex-col justify-between gap-1.5 px-5 py-4">
                {item.content}
              </div>
            );
          }
          const tone = item.tone ?? "default";
          const valueToneClass = tone === "default" ? "text-foreground" : toneTextClass[tone];
          const barToneClass = tone === "default" ? "bg-primary" : toneFillClass[tone];
          const tag = item.active ? item.activeTag : item.idleTag;

          const content = (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground text-xs font-medium">{item.label}</span>
                {tag && (
                  <span
                    className={cn(
                      "text-xs font-medium",
                      item.active || item.toneTag
                        ? tone === "default"
                          ? "text-primary"
                          : toneTextClass[tone]
                        : "text-muted-foreground"
                    )}
                  >
                    {tag}
                  </span>
                )}
              </div>

              <div className="mt-1.5 flex flex-wrap items-baseline gap-1.5">
                <span
                  className={cn(
                    "text-kpi min-w-0 font-mono font-bold tracking-tight wrap-anywhere tabular-nums",
                    valueToneClass
                  )}
                >
                  {item.value}
                </span>
                {item.unit && (
                  <span className="text-muted-foreground font-mono text-xs font-medium">
                    {item.unit}
                  </span>
                )}
                {embedded && item.subtext && (
                  <span className="text-muted-foreground text-xs">{item.subtext}</span>
                )}
              </div>

              {!embedded && item.subtext && (
                <p className="text-muted-foreground mt-1 text-xs">{item.subtext}</p>
              )}

              {item.active &&
                (layoutId && item.slidingIndicator !== false ? (
                  <motion.span
                    layoutId={layoutId}
                    transition={springTransition}
                    aria-hidden="true"
                    data-sliding-indicator="true"
                    className={cn("absolute inset-x-0 bottom-0 h-0.5", barToneClass)}
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    data-sliding-indicator="false"
                    className={cn("absolute inset-x-0 bottom-0 h-0.5", barToneClass)}
                  />
                ))}
            </>
          );

          const itemClasses = cn(
            "relative flex w-full flex-col justify-between px-5 py-4 text-left transition-colors",
            item.active && "bg-muted/40",
            item.onClick &&
              "hover:bg-muted/60 focus-visible:ring-focus cursor-pointer focus-visible:ring-2 focus-visible:outline-hidden focus-visible:ring-inset"
          );

          if (item.onClick) {
            return (
              <button
                key={item.id}
                type="button"
                onClick={item.onClick}
                aria-pressed={item.active}
                aria-label={item.ariaLabel}
                className={itemClasses}
              >
                {content}
              </button>
            );
          }

          return (
            <div key={item.id} className={itemClasses}>
              {content}
            </div>
          );
        })}
      </div>
    </section>
  );

  if (embedded) return strip;
  return <GlassCard className={cn("overflow-hidden p-0", className)}>{strip}</GlassCard>;
};

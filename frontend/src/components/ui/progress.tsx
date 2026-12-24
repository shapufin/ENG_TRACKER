import * as React from "react";
import * as ProgressPrimitive from "@radix-ui/react-progress";

import { cn } from "@/lib/utils";

const Progress = React.forwardRef<
  React.ElementRef<typeof ProgressPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof ProgressPrimitive.Root> & { indicatorClassName?: string }
>(({ className, value, indicatorClassName, ...props }, ref) => (
  <ProgressPrimitive.Root
    ref={ref}
    className={cn("bg-primary/20 relative h-2 w-full overflow-hidden rounded-full", className)}
    {...props}
  >
    <ProgressPrimitive.Indicator
      className={cn(
        "h-full w-full flex-1 transition-all duration-500 ease-out",
        indicatorClassName
      )}
      style={{ transform: `translateX(-${100 - (value || 0)}%)` }}
    />
  </ProgressPrimitive.Root>
));
Progress.displayName = ProgressPrimitive.Root.displayName;

interface BarSegment {
  key: string;
  /** Width as a percentage of the track, clamped to 0-100. */
  value: number;
  className: string;
}

/**
 * Thin multi-segment meter (leave balance, type mix, per-row micro-bar).
 * Pass `label` when the bar is the only statement of the figure; without one it
 * is decorative because the number is printed beside it.
 */
function SegmentedBar({
  segments,
  label,
  className,
}: {
  segments: BarSegment[];
  label?: string;
  className?: string;
}) {
  return (
    <div
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn("bg-muted flex h-1.5 w-full overflow-hidden rounded-full", className)}
    >
      {segments.map((segment) => (
        <div
          key={segment.key}
          data-segment={segment.key}
          className={cn(
            "h-full transition-[width] motion-reduce:transition-none",
            segment.className
          )}
          style={{ width: `${Math.max(0, Math.min(100, segment.value))}%` }}
        />
      ))}
    </div>
  );
}

export { Progress, SegmentedBar };

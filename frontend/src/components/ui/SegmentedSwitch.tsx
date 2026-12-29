import * as React from "react";
import { cn } from "@/lib/utils";

interface SegmentedSwitchOption<T extends string> {
  value: T;
  label: React.ReactNode;
}

interface SegmentedSwitchProps<T extends string> {
  ariaLabel: string;
  ariaDescribedBy?: string;
  options: ReadonlyArray<SegmentedSwitchOption<T>>;
  value: T | null;
  onChange: (value: T) => void;
  /** Active pill tone: "primary" (cobalt in light) or "ink" (high-contrast foreground/background). */
  tone?: "primary" | "ink";
  size?: "xs" | "sm";
  className?: string;
}

export function SegmentedSwitch<T extends string>({
  ariaLabel,
  ariaDescribedBy,
  options,
  value,
  onChange,
  tone = "ink",
  size = "sm",
  className,
}: SegmentedSwitchProps<T>) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      aria-describedby={ariaDescribedBy}
      className={cn("border-border bg-muted/50 inline-flex rounded-lg border p-0.5", className)}
    >
      {options.map((option) => {
        const active = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={cn(
              "focus-visible:ring-ring focus-visible:ring-offset-background rounded-md font-semibold whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:min-h-11",
              size === "xs" ? "px-2.5 py-1 text-xs" : "px-2.5 py-1.5 text-xs",
              active
                ? tone === "ink"
                  ? "bg-foreground text-background"
                  : "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

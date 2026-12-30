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
  /** Active segment: "ink" for filters, "view" (white) for view switches, "primary" (cobalt). */
  tone?: "primary" | "ink" | "view";
  /** Visible caption in front of the segments, hidden on narrow screens. */
  prefix?: React.ReactNode;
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
  prefix,
  className,
}: SegmentedSwitchProps<T>) {
  // Arrow keys, Home and End move between segments; Tab still reaches each one.
  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const buttons = Array.from(event.currentTarget.querySelectorAll("button"));
    const index = buttons.indexOf(event.target as HTMLButtonElement);
    const next = {
      ArrowRight: (index + 1) % buttons.length,
      ArrowLeft: (index - 1 + buttons.length) % buttons.length,
      Home: 0,
      End: buttons.length - 1,
    }[event.key];
    if (index < 0 || next === undefined) return;
    event.preventDefault();
    buttons[next].focus();
  };

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      aria-describedby={ariaDescribedBy}
      onKeyDown={handleKeyDown}
      className={cn("border-border bg-muted/50 inline-flex rounded-lg border p-0.5", className)}
    >
      {prefix && (
        <span className="text-muted-foreground hidden shrink-0 items-center gap-1 px-2 text-xs font-medium lg:inline-flex">
          {prefix}
        </span>
      )}
      {options.map((option) => {
        const active = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={cn(
              "focus-visible:ring-ring focus-visible:ring-offset-background inline-flex items-center justify-center gap-1.5 rounded-md font-semibold whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:min-h-11",
              // Height comes from the control tokens: border and padding add 6px to the shell.
              size === "xs"
                ? "h-[calc(var(--control-h-sm)-6px)] px-2.5 text-xs"
                : "h-[calc(var(--control-h)-6px)] px-2.5 text-xs",
              active
                ? tone === "ink"
                  ? "bg-foreground text-background"
                  : tone === "view"
                    ? "bg-card text-foreground shadow-2xs"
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

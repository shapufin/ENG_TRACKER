import React from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { IconWell } from "@/components/ui/IconWell";
import type { Tone } from "@/components/ui/tone";

type EmptyStateProps = BaseProps &
  (
    | { size?: "sm" | "md"; icon: LucideIcon; title: string }
    /** One line inside a table, drawer or card: no icon, no box. */
    | { size: "inline"; icon?: undefined; title: React.ReactNode }
  );

interface BaseProps {
  /** Decorative icon shown inside a tinted IconWell. Hidden from assistive tech. */
  description?: string;
  /** Optional CTA slot (e.g. a Button). Rendered only when provided. */
  action?: React.ReactNode;
  secondaryAction?: React.ReactNode;
  /** IconWell tone. md: centred block. sm: left-aligned row for table and chart slots. */
  tone?: Tone;
  /** "What will appear" sample; decorative, hidden from assistive tech. */
  preview?: React.ReactNode;
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon: Icon,
  title,
  description,
  action,
  secondaryAction,
  tone = "neutral",
  size = "md",
  preview,
  className,
}) => {
  const actions =
    action || secondaryAction ? (
      <div
        className={cn(
          "flex flex-wrap items-center gap-2",
          size === "md" ? "justify-center" : "shrink-0"
        )}
      >
        {action}
        {secondaryAction}
      </div>
    ) : null;

  if (size === "inline" || !Icon) {
    return (
      <div className={cn("flex flex-col items-center gap-2 px-4 py-6 text-center", className)}>
        <p className="text-muted-foreground text-xs">{title}</p>
        {description && <p className="text-muted-foreground text-xs">{description}</p>}
        {actions}
      </div>
    );
  }

  if (size === "sm") {
    return (
      <div className={cn("flex flex-row flex-wrap items-center gap-3 p-4 text-left", className)}>
        <IconWell tone={tone} size="md">
          <Icon className="h-4 w-4" />
        </IconWell>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{title}</p>
          {description && (
            <p className="text-muted-foreground mt-0.5 text-sm text-pretty">{description}</p>
          )}
        </div>
        {actions}
        {preview && (
          <div aria-hidden="true" className="pointer-events-none w-full opacity-70">
            {preview}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={cn("flex flex-col items-center gap-3 p-8 text-center", className)}>
      <IconWell tone={tone} size="md">
        <Icon className="h-4 w-4" />
      </IconWell>
      <div className="max-w-md">
        <p className="text-sm font-medium">{title}</p>
        {description && (
          <p className="text-muted-foreground mt-1 text-sm text-pretty">{description}</p>
        )}
      </div>
      {actions}
      {preview && (
        <div aria-hidden="true" className="pointer-events-none w-full opacity-70">
          {preview}
        </div>
      )}
    </div>
  );
};

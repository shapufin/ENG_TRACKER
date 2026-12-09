import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface SectionBandProps {
  title: string;
  description?: string;
  actions?: ReactNode;
  divider?: boolean;
  children: ReactNode;
  className?: string;
}

/**
 * Executive section band with optional top hairline divider, concise title/subtitle,
 * and right-aligned action slot.
 */
export function SectionBand({
  title,
  description,
  actions,
  divider = false,
  children,
  className,
}: SectionBandProps) {
  return (
    <section className={cn("space-y-3", divider && "border-line-subtle border-t pt-5", className)}>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-foreground text-sm font-semibold tracking-tight sm:text-base">
            {title}
          </h2>
          {description && <p className="text-muted-foreground mt-0.5 text-xs">{description}</p>}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-1.5">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

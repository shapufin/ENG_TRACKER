import React from "react";
import { cn } from "@/lib/utils";
import { surface } from "@/components/ui/surface";

interface CardHeaderBandProps {
  title: React.ReactNode;
  /** Heading level; h3 for cards that sit under a section heading. */
  as?: "h2" | "h3";
  /** Count tag or quiet note on the title line. */
  badge?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}

/** Tinted title band of a workspace card: title and count left, actions right. */
export const CardHeaderBand: React.FC<CardHeaderBandProps> = ({
  title,
  as: Heading = "h2",
  badge,
  description,
  actions,
  className,
}) => (
  <div
    className={cn(
      surface.band,
      "flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 sm:px-5",
      className
    )}
  >
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        <Heading className="text-foreground flex items-center gap-2 text-sm font-bold">
          {title}
        </Heading>
        {badge}
      </div>
      {description && <p className="text-muted-foreground mt-0.5 text-xs">{description}</p>}
    </div>
    {actions && <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div>}
  </div>
);

/** Tinted footer strip of a workspace card: row count, totals or a source note. */
export const CardFooterBand: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className,
}) => (
  <div
    className={cn(
      surface.band,
      "text-muted-foreground flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2.5 text-xs sm:px-5",
      className
    )}
  >
    {children}
  </div>
);

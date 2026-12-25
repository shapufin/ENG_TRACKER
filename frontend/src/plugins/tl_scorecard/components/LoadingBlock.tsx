import React from "react";
import { cn } from "@/lib/utils";

/** A pulsing box in the place of a list. The label is for screen readers. */
export const LoadingBlock: React.FC<{ label: string; className?: string }> = ({
  label,
  className,
}) => (
  <div
    aria-busy="true"
    className={cn(
      "bg-muted/40 h-40 animate-pulse rounded-xl border motion-reduce:animate-none",
      className
    )}
  >
    <span className="sr-only">{label}</span>
  </div>
);

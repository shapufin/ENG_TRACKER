import React from "react";
import { cn } from "@/lib/utils";
import { GlassCard } from "./GlassCard";
import { Loader2 } from "lucide-react";

interface LoadingCardProps {
  title?: string;
  rows?: number;
  className?: string;
  children?: React.ReactNode;
  /** Inside a card or drawer: no second edge, fill or shadow. */
  flat?: boolean;
}

export const LoadingCard: React.FC<LoadingCardProps> = ({
  title,
  rows = 3,
  className,
  children,
  flat = false,
}) => {
  return (
    <GlassCard
      className={cn("p-4", flat && "border-0 bg-transparent shadow-none", className)}
      delay={0}
    >
      {title && (
        <div className="mb-3 flex items-center gap-2">
          <Loader2 className="text-primary h-4 w-4 animate-spin" />
          <span className="text-muted-foreground text-sm font-medium">{title}</span>
        </div>
      )}
      <div className="space-y-3">
        {Array.from({ length: rows }).map((_, i) => (
          <div
            key={i}
            className="bg-muted/60 h-4 w-full animate-pulse rounded"
            style={{ width: `${85 - i * 15}%` }}
          />
        ))}
      </div>
      {children}
    </GlassCard>
  );
};

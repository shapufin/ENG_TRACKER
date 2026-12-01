import React from "react";
import { motion } from "framer-motion";
import { DURATION, EASE, useMotionTransition } from "@/lib/motion";
import { cn } from "@/lib/utils";

interface PageShellProps {
  title: string;
  /** Plain text or composed meta (e.g. text + avatar stack); rendered as-is. */
  subtitle?: React.ReactNode;
  category?: string;
  /** Optional badge rendered inline next to the title (e.g. a status pill). */
  titleBadge?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

const PageShellComponent: React.FC<PageShellProps> = ({
  title,
  subtitle,
  category,
  titleBadge,
  actions,
  children,
  className,
}) => {
  const contentTransition = useMotionTransition({ duration: DURATION.fast, ease: EASE.out });

  return (
    <div className={cn("space-y-6", className)}>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          {category && (
            <p className="text-muted-foreground text-xs tracking-[0.25em] uppercase">{category}</p>
          )}
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-balance">{title}</h1>
            {titleBadge}
          </div>
          {subtitle && (
            <div className="text-muted-foreground mt-2 text-sm sm:text-base">{subtitle}</div>
          )}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      <motion.div
        className="space-y-6"
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={contentTransition}
      >
        {children}
      </motion.div>
    </div>
  );
};

export const PageShell = React.memo(PageShellComponent);
PageShell.displayName = "PageShell";

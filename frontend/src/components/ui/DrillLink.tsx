import React from "react";
import { Link, type LinkProps } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";

/** Trailing "Open ->" link from a row or card to its detail page. */
export const DrillLink: React.FC<LinkProps> = ({ children, className, ...props }) => (
  <Link
    {...props}
    className={cn(
      "text-primary focus-visible:ring-ring inline-flex shrink-0 items-center gap-1 rounded-sm text-xs font-medium whitespace-nowrap hover:underline focus-visible:ring-2 focus-visible:outline-hidden pointer-coarse:min-h-11",
      className
    )}
  >
    {children}
    <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
  </Link>
);

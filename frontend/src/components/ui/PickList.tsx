import React from "react";
import { cn } from "@/lib/utils";

/**
 * A short scrolling list inside a dialog field. The dialog body stays `DialogBody`;
 * this is the one other scroller a dialog may hold. Set the height with `max-h-*`.
 */
export const PickList: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  ...props
}) => <div className={cn("max-h-32 overflow-y-auto overscroll-contain", className)} {...props} />;

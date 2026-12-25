import React from "react";
import { ChevronDown, type LucideIcon } from "lucide-react";
import { touchTarget } from "@/components/ui/controlSurface";
import { SCORECARD_CARD_CLASS } from "../scorecard/primitives";
import { cn } from "@/lib/utils";

/** Help beside the page: open on a wide screen, folded where it would push the page down. */
export const RailCard: React.FC<{
  icon: LucideIcon;
  title: string;
  open: boolean;
  children: React.ReactNode;
}> = ({ icon: Icon, title, open, children }) => (
  <details open={open} className={cn(SCORECARD_CARD_CLASS, "group overflow-hidden p-0")}>
    <summary
      className={cn(
        "focus-visible:ring-ring flex cursor-pointer list-none items-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold focus-visible:ring-2 focus-visible:outline-hidden focus-visible:ring-inset [&::-webkit-details-marker]:hidden",
        touchTarget
      )}
    >
      <Icon className="text-muted-foreground h-4 w-4" aria-hidden="true" />
      <h2>{title}</h2>
      <ChevronDown
        className="text-muted-foreground ml-auto h-4 w-4 transition-transform group-open:rotate-180 motion-reduce:transition-none"
        aria-hidden="true"
      />
    </summary>
    <div className="px-4 pb-4">{children}</div>
  </details>
);

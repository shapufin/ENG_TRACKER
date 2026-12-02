import React from "react";
import { Ban, CheckCircle2, Clock, XCircle } from "lucide-react";
import { toneTextClass } from "@/components/ui/tone";
import { cn } from "@/lib/utils";
import type { Status } from "@/types";

const TEAM_STATUS_STYLE: Record<
  Status | "cancelled",
  { icon: typeof CheckCircle2; label: string; className: string }
> = {
  approved: { icon: CheckCircle2, label: "Approved", className: toneTextClass.success },
  pending: { icon: Clock, label: "Pending", className: toneTextClass.warning },
  rejected: { icon: XCircle, label: "Rejected", className: toneTextClass.danger },
  cancelled: { icon: Ban, label: "Cancelled", className: "text-muted-foreground" },
};

/** Plain icon + coloured semibold label (mockup StatusCell) — no rounded pill. */
export const TeamStatusLabel: React.FC<{
  status: string;
  pendingCount?: number;
  totalCount?: number;
}> = ({ status, pendingCount, totalCount }) => {
  if (status === "pending" && pendingCount !== undefined && totalCount !== undefined) {
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap tabular-nums",
          toneTextClass.warning
        )}
      >
        <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>
          {pendingCount}/{totalCount} pending
        </span>
      </span>
    );
  }
  const cfg = TEAM_STATUS_STYLE[status as keyof typeof TEAM_STATUS_STYLE];
  if (!cfg) {
    return (
      <span className="text-muted-foreground inline-flex items-center text-xs font-semibold whitespace-nowrap">
        {status}
      </span>
    );
  }
  const Icon = cfg.icon;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap",
        cfg.className
      )}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{cfg.label}</span>
    </span>
  );
};

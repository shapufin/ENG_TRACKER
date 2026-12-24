import { AlertTriangle, CheckCircle2, Clock, HelpCircle } from "lucide-react";
import { PM_SLA_STATE_LABELS, type PmSlaState } from "@/lib/pmLeaveUtils";
import { cn } from "@/lib/utils";

const STYLES = {
  breached: {
    Icon: AlertTriangle,
    className: "border-tone-danger-border bg-tone-danger-surface text-tone-danger-text",
  },
  near_sla: {
    Icon: Clock,
    className: "border-tone-warning-border bg-tone-warning-surface text-tone-warning-text",
  },
  healthy: {
    Icon: CheckCircle2,
    className: "border-tone-success-border bg-tone-success-surface text-tone-success-text",
  },
  unavailable: { Icon: HelpCircle, className: "border-border bg-muted text-muted-foreground" },
} as const;

export function PmSlaPill({
  status,
  label,
  loading,
}: {
  status: PmSlaState;
  label?: string;
  loading?: boolean;
}) {
  if (loading)
    return (
      <span className="text-muted-foreground text-xs" role="status">
        Loading…
      </span>
    );
  const { Icon, className } = STYLES[status];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        className
      )}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      {label ?? PM_SLA_STATE_LABELS[status]}
    </span>
  );
}

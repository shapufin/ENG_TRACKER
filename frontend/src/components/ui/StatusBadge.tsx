import React from "react";
import { cn } from "@/lib/utils";
import { CheckCircle2, XCircle, AlertCircle, Ban, Clock } from "lucide-react";
import { toneTextClass, type Tone } from "@/components/ui/tone";

export type StatusVariant = "pending" | "approved" | "rejected" | "cancelled";

interface StatusBadgeProps {
  variant: StatusVariant;
  label?: string;
  className?: string;
  isCompact?: boolean;
  isShowIcon?: boolean;
  /** "pill" (default): tinted rounded badge. "plain": icon + coloured text, no chrome. */
  appearance?: "pill" | "plain";
}

const VARIANT_CONFIG: Record<
  StatusVariant,
  {
    base: string;
    text: string;
    border: string;
    icon: React.ElementType;
    defaultLabel: string;
  }
> = {
  pending: {
    base: "bg-warning/10",
    text: "text-tone-warning-text",
    border: "border-warning/20",
    icon: AlertCircle,
    defaultLabel: "Pending",
  },
  approved: {
    base: "bg-success/10",
    text: "text-tone-success-text",
    border: "border-success/20",
    icon: CheckCircle2,
    defaultLabel: "Approved",
  },
  rejected: {
    base: "bg-destructive/10",
    text: "text-tone-danger-text",
    border: "border-destructive/20",
    icon: XCircle,
    defaultLabel: "Rejected",
  },
  cancelled: {
    base: "bg-muted",
    text: "text-muted-foreground",
    border: "border-border",
    icon: Ban,
    defaultLabel: "Cancelled",
  },
};

const PLAIN_TONE: Record<StatusVariant, Tone> = {
  pending: "warning",
  approved: "success",
  rejected: "danger",
  cancelled: "neutral",
};

const PLAIN_ICON: Record<StatusVariant, React.ElementType> = {
  pending: Clock,
  approved: CheckCircle2,
  rejected: XCircle,
  cancelled: Ban,
};

export const StatusBadge: React.FC<StatusBadgeProps> = ({
  variant,
  label,
  className,
  isCompact = false,
  isShowIcon = true,
  appearance = "pill",
}) => {
  const cfg = VARIANT_CONFIG[variant] || VARIANT_CONFIG.pending;

  if (appearance === "plain") {
    const PlainIcon = PLAIN_ICON[variant] || PLAIN_ICON.pending;
    return (
      <span
        role="status"
        aria-label={label || cfg.defaultLabel}
        className={cn(
          "inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap",
          toneTextClass[PLAIN_TONE[variant] || PLAIN_TONE.pending],
          className
        )}
      >
        {isShowIcon && (
          <PlainIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        )}
        <span>{label || cfg.defaultLabel}</span>
      </span>
    );
  }

  const Icon = cfg.icon;

  return (
    <div
      role="status"
      aria-label={label || cfg.defaultLabel}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold backdrop-blur-sm transition-colors",
        cfg.base,
        cfg.text,
        cfg.border,
        isCompact && "gap-1 px-1.5 py-0 text-xs",
        className
      )}
    >
      {isShowIcon && (
        <Icon className={cn("h-3.5 w-3.5 shrink-0", isCompact && "h-3 w-3")} aria-hidden="true" />
      )}
      <span className="truncate">{label || cfg.defaultLabel}</span>
    </div>
  );
};

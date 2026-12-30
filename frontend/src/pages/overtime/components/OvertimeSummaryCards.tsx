import { Card } from "@/components/ui/card";
import React, { useState } from "react";
import { StatCard, STAT_CARD_MICRO_LABEL, type StatCardProps } from "@/components/ui/StatCard";
import { AnimatedNumber } from "@/components/ui/AnimatedNumber";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { toneFillClass, toneSurfaceClass, toneTextClass } from "@/components/ui/tone";
import { ChevronDown, Clock, FileText, CheckCircle, AlertCircle, XCircle } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

const summaryKeys = [
  "total_hours",
  "total_entries",
  "approved_hours",
  "pending_hours",
  "rejected_hours",
] as const;

const SUMMARY_LABELS: Record<(typeof summaryKeys)[number], string> = {
  total_hours: "TOTAL HOURS",
  total_entries: "ENTRIES INCL. REJECTED",
  approved_hours: "APPROVED HOURS",
  pending_hours: "PENDING HOURS",
  rejected_hours: "REJECTED HOURS",
};

const SUMMARY_CONFIG: Record<
  (typeof summaryKeys)[number],
  {
    icon: LucideIcon;
    glow: NonNullable<StatCardProps["glow"]>;
    iconColorClass: string;
    iconWellClass: string;
    progressColorClass: string;
  }
> = {
  total_hours: {
    icon: Clock,
    glow: "primary",
    iconColorClass: toneTextClass.info,
    iconWellClass: `border ${toneSurfaceClass.info}`,
    progressColorClass: toneFillClass.info,
  },
  total_entries: {
    icon: FileText,
    glow: "primary",
    iconColorClass: toneTextClass.accent,
    iconWellClass: `border ${toneSurfaceClass.accent}`,
    progressColorClass: toneFillClass.accent,
  },
  approved_hours: {
    icon: CheckCircle,
    glow: "success",
    iconColorClass: toneTextClass.success,
    iconWellClass: `border ${toneSurfaceClass.success}`,
    progressColorClass: toneFillClass.success,
  },
  pending_hours: {
    icon: AlertCircle,
    glow: "warning",
    iconColorClass: toneTextClass.warning,
    iconWellClass: `border ${toneSurfaceClass.warning}`,
    progressColorClass: toneFillClass.warning,
  },
  rejected_hours: {
    icon: XCircle,
    glow: "destructive",
    iconColorClass: toneTextClass.danger,
    iconWellClass: `border ${toneSurfaceClass.danger}`,
    progressColorClass: toneFillClass.danger,
  },
};

/** Subtle "+3" next to the total; the tooltip says where those hours come from. */
const CarriedBadge: React.FC<{ hours: number }> = ({ hours }) => {
  const label = `+${Number(hours.toFixed(2))}`;
  return (
    <TooltipProvider delayDuration={150}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={`${label}h carried from last month`}
            className={`${toneTextClass.info} ml-1.5 inline-flex min-h-6 min-w-6 items-center justify-center rounded-md align-middle text-xs font-medium tabular-nums`}
          >
            {label}
          </button>
        </TooltipTrigger>
        <TooltipContent collisionPadding={8}>{label}h carried from last month</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
};

interface OvertimeSummaryCardsProps {
  summary:
    | (Record<(typeof summaryKeys)[number], number> & { carried_hours?: number })
    | null
    | undefined;
  /** TL-flavored cards render a mockup-matching progress bar; Employee cards do not. */
  isTeamLeader?: boolean;
}

export const OvertimeSummaryCards: React.FC<OvertimeSummaryCardsProps> = ({
  summary,
  isTeamLeader,
}) => {
  const [open, setOpen] = useState(false);
  if (!summary) return null;
  const totalHours = Number(summary.total_hours) || 0;
  const totalEntries = Number(summary.total_entries) || 0;
  const approvedHours = Number(summary.approved_hours) || 0;
  const pendingHours = Number(summary.pending_hours) || 0;
  const rejectedHours = Number(summary.rejected_hours) || 0;
  // The API sends decimals as strings; coerce before comparing or formatting.
  const carriedHours = Number(summary.carried_hours) || 0;
  const progressByKey: Record<(typeof summaryKeys)[number], number | undefined> = {
    total_hours: isTeamLeader ? (totalHours > 0 ? 100 : 0) : undefined,
    total_entries: isTeamLeader ? (totalEntries > 0 ? 100 : 0) : undefined,
    approved_hours: isTeamLeader && totalHours > 0 ? (approvedHours / totalHours) * 100 : undefined,
    pending_hours: isTeamLeader && totalHours > 0 ? (pendingHours / totalHours) * 100 : undefined,
    // Total hours leave rejected ones out, so their share is of everything logged.
    rejected_hours:
      isTeamLeader && totalHours + rejectedHours > 0
        ? (rejectedHours / (totalHours + rejectedHours)) * 100
        : undefined,
  };
  return (
    <Card className="px-4 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="focus-visible:ring-ring text-foreground inline-flex items-center gap-2 rounded-md text-xs font-medium focus-visible:ring-2 focus-visible:outline-hidden"
        >
          <ChevronDown
            className={cn(
              "text-muted-foreground h-4 w-4 transition-transform",
              open && "rotate-180"
            )}
          />
          <span>Account monthly summary</span>
          <span className="text-muted-foreground tabular-nums">
            ({Number(totalHours.toFixed(2))}h total · {Number(approvedHours.toFixed(2))}h approved ·{" "}
            {Number(rejectedHours.toFixed(2))}h rejected, not counted)
          </span>
        </button>
        {carriedHours > 0 && <CarriedBadge hours={carriedHours} />}
      </div>

      {open && (
        <div className="mt-3 grid grid-cols-2 gap-4 lg:grid-cols-5 [&>:last-child:nth-child(odd)]:col-span-2 lg:[&>:last-child:nth-child(odd)]:col-span-1">
          {summaryKeys.map((k, i) => {
            const cfg = SUMMARY_CONFIG[k];
            return (
              <StatCard
                key={k}
                label={SUMMARY_LABELS[k]}
                labelClassName={STAT_CARD_MICRO_LABEL}
                value={
                  <>
                    <AnimatedNumber value={summary[k]} decimals={k.endsWith("_hours") ? 2 : 0} />
                    {k === "total_hours" && carriedHours > 0 && (
                      <CarriedBadge hours={carriedHours} />
                    )}
                  </>
                }
                icon={cfg.icon}
                glow={cfg.glow}
                iconColorClass={cfg.iconColorClass}
                iconWellClass={cfg.iconWellClass}
                delay={i * 0.05}
                progressPercent={progressByKey[k]}
                progressColorClass={cfg.progressColorClass}
              />
            );
          })}
        </div>
      )}
    </Card>
  );
};

import React from "react";
import { cn } from "@/lib/utils";
import { toneFillClass, toneTextClass } from "@/components/ui/tone";
import type { LeaveRequest } from "@/types";

export type LeaveFilterStatus = "all" | "pending" | "approved" | "rejected";
export type LeaveFilterType = "all" | LeaveRequest["request_type"];

interface LeaveKpiStripProps {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
  vacation: number;
  sick: number;
  recovery: number;
  exhaustedCount: number;
  lowBalanceCount: number;
  activeStatus: LeaveFilterStatus;
  activeType: LeaveFilterType;
  lowBalanceOnly: boolean;
  onSelectStatus: (status: LeaveFilterStatus) => void;
  onSelectType: (type: LeaveFilterType) => void;
  onToggleLowBalance: () => void;
}

/**
 * 4-cell bordered interactive KPI strip matching the leave request mockup layout
 * using Obsidian Enterprise semantic tokens.
 */
export const LeaveKpiStrip: React.FC<LeaveKpiStripProps> = ({
  total,
  pending,
  approved,
  rejected,
  vacation,
  sick,
  recovery,
  exhaustedCount,
  lowBalanceCount,
  activeStatus,
  activeType,
  lowBalanceOnly,
  onSelectStatus,
  onSelectType,
  onToggleLowBalance,
}) => {
  const safeTotal = Math.max(1, vacation + sick + recovery);
  const vacPct = (vacation / safeTotal) * 100;
  const sickPct = (sick / safeTotal) * 100;
  const recPct = (recovery / safeTotal) * 100;
  const totalWatch = exhaustedCount + lowBalanceCount;
  const isAllActive = activeStatus === "all" && activeType === "all" && !lowBalanceOnly;

  return (
    <section
      aria-label="Leave summary metrics"
      className="border-line-subtle bg-card overflow-hidden rounded-2xl border shadow-xs"
    >
      <div className="divide-line-subtle grid grid-cols-1 divide-y sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
        {/* 1. Total requests */}
        <button
          type="button"
          aria-pressed={isAllActive}
          onClick={() => onSelectStatus("all")}
          className={cn(
            "border-line-subtle flex cursor-pointer flex-col justify-between p-4 text-left transition-colors sm:border-r sm:border-b lg:border-r-0 lg:border-b-0 lg:px-5 lg:py-4",
            isAllActive ? "bg-muted/60" : "hover:bg-muted/40"
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground text-xs font-medium">Total requests</span>
            <span
              className={cn("font-mono text-xs font-medium tabular-nums", toneTextClass.success)}
            >
              {approved} approved
            </span>
          </div>
          <div className="text-foreground mt-2 font-mono text-2xl leading-none font-bold tracking-tight tabular-nums">
            {total}
          </div>
          <p className="text-muted-foreground mt-2 text-xs tabular-nums">
            {rejected === 0 ? "0 rejected" : `${rejected} rejected`}
          </p>
        </button>

        {/* 2. Pending review */}
        <button
          type="button"
          aria-pressed={activeStatus === "pending"}
          onClick={() => onSelectStatus(activeStatus === "pending" ? "all" : "pending")}
          className={cn(
            "border-line-subtle flex cursor-pointer flex-col justify-between p-4 text-left transition-colors sm:border-b lg:border-b-0 lg:px-5 lg:py-4",
            activeStatus === "pending" ? "bg-tone-warning-surface/60" : "hover:bg-muted/40"
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground text-xs font-medium">Pending review</span>
            {pending > 0 && (
              <span className={cn("text-xs font-medium", toneTextClass.warning)}>
                Action needed
              </span>
            )}
          </div>
          <div
            className={cn(
              "mt-2 font-mono text-2xl leading-none font-bold tracking-tight tabular-nums",
              pending > 0 ? toneTextClass.warning : "text-foreground"
            )}
          >
            {pending}
          </div>
          <p className="text-muted-foreground mt-2 text-xs">
            {pending > 0 ? "Click to filter pending queue" : "All submissions reviewed"}
          </p>
        </button>

        {/* 3. Leave type mix */}
        <div className="border-line-subtle flex flex-col justify-between p-4 sm:border-r lg:border-r-0 lg:px-5 lg:py-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground text-xs font-medium">Leave type mix</span>
            {activeType !== "all" && (
              <button
                type="button"
                onClick={() => onSelectType("all")}
                className="text-primary cursor-pointer text-xs font-medium hover:underline"
              >
                Clear
              </button>
            )}
          </div>

          <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1 tabular-nums">
            <button
              type="button"
              aria-pressed={activeType === "vacation"}
              onClick={() => onSelectType(activeType === "vacation" ? "all" : "vacation")}
              className={cn(
                "inline-flex cursor-pointer items-baseline gap-1 text-left transition-colors",
                activeType === "vacation"
                  ? toneTextClass.info
                  : "text-foreground hover:text-tone-info-text"
              )}
            >
              <span className="font-mono text-lg font-bold">{vacation}</span>
              <span className="text-muted-foreground text-xs">Vac</span>
            </button>

            <span className="text-border" aria-hidden="true">
              ·
            </span>

            <button
              type="button"
              aria-pressed={activeType === "sick"}
              onClick={() => onSelectType(activeType === "sick" ? "all" : "sick")}
              className={cn(
                "inline-flex cursor-pointer items-baseline gap-1 text-left transition-colors",
                activeType === "sick"
                  ? toneTextClass.warning
                  : "text-foreground hover:text-tone-warning-text"
              )}
            >
              <span className="font-mono text-lg font-bold">{sick}</span>
              <span className="text-muted-foreground text-xs">Sick</span>
            </button>

            <span className="text-border" aria-hidden="true">
              ·
            </span>

            <button
              type="button"
              aria-pressed={activeType === "recovery_holiday"}
              onClick={() =>
                onSelectType(activeType === "recovery_holiday" ? "all" : "recovery_holiday")
              }
              className={cn(
                "inline-flex cursor-pointer items-baseline gap-1 text-left transition-colors",
                activeType === "recovery_holiday"
                  ? toneTextClass.success
                  : "text-foreground hover:text-tone-success-text"
              )}
            >
              <span className="font-mono text-lg font-bold">{recovery}</span>
              <span className="text-muted-foreground text-xs">Rec</span>
            </button>
          </div>

          <div className="bg-muted mt-2.5 flex h-1.5 w-full overflow-hidden rounded-full">
            {vacPct > 0 && (
              <div style={{ width: `${vacPct}%` }} className={cn("h-full", toneFillClass.info)} />
            )}
            {sickPct > 0 && (
              <div
                style={{ width: `${Math.max(sickPct, 2)}%` }}
                className={cn("h-full", toneFillClass.warning)}
              />
            )}
            {recPct > 0 && (
              <div
                style={{ width: `${Math.max(recPct, 2)}%` }}
                className={cn("h-full", toneFillClass.success)}
              />
            )}
          </div>
        </div>

        {/* 4. Low balance watch */}
        <button
          type="button"
          aria-pressed={lowBalanceOnly}
          onClick={onToggleLowBalance}
          className={cn(
            "flex cursor-pointer flex-col justify-between p-4 text-left transition-colors lg:px-5 lg:py-4",
            lowBalanceOnly ? "bg-tone-danger-surface/50" : "hover:bg-muted/40"
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground text-xs font-medium">Low balance watch</span>
            {exhaustedCount > 0 && (
              <span
                className={cn("font-mono text-xs font-semibold tabular-nums", toneTextClass.danger)}
              >
                {exhaustedCount} at 0d
              </span>
            )}
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span
              className={cn(
                "font-mono text-2xl leading-none font-bold tracking-tight tabular-nums",
                exhaustedCount > 0 ? toneTextClass.danger : "text-foreground"
              )}
            >
              {totalWatch}
            </span>
            <span className="text-muted-foreground text-xs">
              {totalWatch === 1 ? "employee" : "employees"}
            </span>
          </div>
          <p className="text-muted-foreground mt-2 text-xs tabular-nums">
            {lowBalanceCount} with 1–5d remaining · click to filter
          </p>
        </button>
      </div>
    </section>
  );
};

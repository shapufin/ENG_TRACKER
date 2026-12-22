import React from "react";
import { StatCard, STAT_CARD_MICRO_LABEL } from "@/components/ui/StatCard";
import { AnimatedNumber } from "@/components/ui/AnimatedNumber";
import { toneFillClass, toneSurfaceClass, toneTextClass } from "@/components/ui/tone";
import { Plane, Check, Calendar } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { deriveVacationBalanceFromBalances } from "@/lib/vacation-balance";
import { currentBusinessYear } from "@/lib/date-format-utils";
import type { LeaveBalance } from "@/types";

interface LeaveStatsCardsProps {
  pendingCount: number;
  approvedCount: number;
  balances: LeaveBalance[] | undefined;
  isLoading: boolean;
  /** TL-flavored cards render a mockup-matching progress bar; Employee cards do not. */
  isTeamLeader?: boolean;
}

interface CardConfig {
  icon: LucideIcon;
  label: string;
  value: number;
  suffix?: string;
  glow: "primary" | "success" | "warning" | "destructive" | "none";
  iconColorClass: string;
  iconWellClass: string;
  delay: number;
  progressPercent?: number;
  progressColorClass?: string;
}

const StatCardContent: React.FC<CardConfig & { isLoading: boolean }> = ({
  icon: Icon,
  label,
  value,
  suffix,
  glow,
  iconColorClass,
  iconWellClass,
  delay,
  isLoading,
  progressPercent,
  progressColorClass,
}) => (
  <StatCard
    label={label}
    labelClassName={STAT_CARD_MICRO_LABEL}
    value={
      isLoading ? (
        <span className="animate-pulse">...</span>
      ) : (
        <AnimatedNumber value={value} suffix={suffix} decimals={Number.isInteger(value) ? 0 : 1} />
      )
    }
    icon={Icon}
    glow={glow}
    iconColorClass={iconColorClass}
    iconWellClass={iconWellClass}
    delay={delay}
    progressPercent={progressPercent}
    progressColorClass={progressColorClass}
  />
);

export const LeaveStatsCards: React.FC<LeaveStatsCardsProps> = ({
  pendingCount,
  approvedCount,
  balances,
  isLoading,
  isTeamLeader,
}) => {
  const currentYear = currentBusinessYear();
  const vacationBreakdown = deriveVacationBalanceFromBalances(balances, currentYear);
  const vacationBalance = (balances ?? []).find(
    (b) => b.leave_type === "vacation" && !b.is_carry_over && b.year === currentYear
  );
  const totalUsedDays = (balances ?? [])
    .filter(
      (b) =>
        b.leave_type === "vacation" &&
        (b.is_carry_over ? b.year === currentYear - 1 : b.year === currentYear)
    )
    .reduce((sum, b) => sum + (Number(b.used_days) || 0), 0);
  const hasLiveAccrual =
    vacationBreakdown?.current?.liveAccruedBalance !== undefined ||
    vacationBreakdown?.current?.monthlyAccruedDays !== undefined;
  const balanceValue = hasLiveAccrual
    ? (vacationBreakdown?.liveAccruedBalance ?? 0)
    : (vacationBreakdown?.remainingDays ?? 0);
  const totalAllowanceDays = vacationBalance?.total_days ?? 0;

  const requestTotal = pendingCount + approvedCount;
  const pendingPercent =
    isTeamLeader && requestTotal > 0 ? (pendingCount / requestTotal) * 100 : undefined;
  const approvedPercent =
    isTeamLeader && requestTotal > 0 ? (approvedCount / requestTotal) * 100 : undefined;
  const balancePercent =
    isTeamLeader && totalAllowanceDays > 0
      ? Math.max(0, Math.min(100, (balanceValue / totalAllowanceDays) * 100))
      : undefined;
  const usedPercent =
    isTeamLeader && totalAllowanceDays > 0 ? (totalUsedDays / totalAllowanceDays) * 100 : undefined;

  const cards: CardConfig[] = [
    {
      icon: Plane,
      label: "Pending",
      value: pendingCount,
      glow: "warning",
      iconColorClass: toneTextClass.warning,
      iconWellClass: `border ${toneSurfaceClass.warning}`,
      delay: 0,
      progressPercent: pendingPercent,
      progressColorClass: toneFillClass.warning,
    },
    {
      icon: Check,
      label: "Approved",
      value: approvedCount,
      glow: "success",
      iconColorClass: toneTextClass.success,
      iconWellClass: `border ${toneSurfaceClass.success}`,
      delay: 0.05,
      progressPercent: approvedPercent,
      progressColorClass: toneFillClass.success,
    },
    {
      icon: Plane,
      label: "Vacation Balance",
      value: balanceValue,
      suffix: "d",
      glow: "none",
      iconColorClass: toneTextClass.info,
      iconWellClass: `border ${toneSurfaceClass.info}`,
      delay: 0.1,
      progressPercent: balancePercent,
      progressColorClass: toneFillClass.info,
    },
    {
      icon: Calendar,
      label: "Total Used Days",
      value: totalUsedDays,
      suffix: "d",
      glow: "none",
      iconColorClass: toneTextClass.neutral,
      iconWellClass: `border ${toneSurfaceClass.neutral}`,
      delay: 0.12,
      progressPercent: usedPercent,
      progressColorClass: toneFillClass.danger,
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {cards.map((cfg) => (
        <StatCardContent key={cfg.label} {...cfg} isLoading={isLoading} />
      ))}
    </div>
  );
};

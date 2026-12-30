import React from "react";
import { KpiStrip } from "@/components/ui/KpiStrip";
import { deriveVacationBalanceFromBalances } from "@/lib/vacation-balance";
import { currentBusinessYear } from "@/lib/date-format-utils";
import type { LeaveBalance } from "@/types";

interface LeaveStatsCardsProps {
  pendingCount: number;
  approvedCount: number;
  balances: LeaveBalance[] | undefined;
  isLoading: boolean;
}

const days = (value: number) => `${Number.isInteger(value) ? value : value.toFixed(1)}d`;

export const LeaveStatsCards: React.FC<LeaveStatsCardsProps> = ({
  pendingCount,
  approvedCount,
  balances,
  isLoading,
}) => {
  const currentYear = currentBusinessYear();
  const vacationBreakdown = deriveVacationBalanceFromBalances(balances, currentYear);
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

  const figure = (value: string) => (isLoading ? "..." : value);

  return (
    <KpiStrip
      ariaLabel="Leave summary"
      phoneColumns={2}
      items={[
        {
          id: "pending",
          label: "Pending",
          value: figure(String(pendingCount)),
          tone: pendingCount > 0 ? "warning" : "default",
          idleTag: pendingCount > 0 ? "Action needed" : undefined,
          toneTag: true,
        },
        { id: "approved", label: "Approved", value: figure(String(approvedCount)) },
        { id: "balance", label: "Vacation balance", value: figure(days(balanceValue)) },
        { id: "used", label: "Total used days", value: figure(days(totalUsedDays)) },
      ]}
    />
  );
};

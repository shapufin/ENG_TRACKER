import React from "react";
import { KpiStrip, type KpiStripItem } from "@/components/ui/KpiStrip";

export type PendingStatType = "overtime" | "standby" | "leave";

interface TLApprovalStatsProps {
  issues?: Partial<Record<PendingStatType, { label: string; retry?: () => void } | undefined>>;
  overtimeCount: number;
  standbyCount: number;
  leaveCount: number;
  isLoading: {
    overtime: boolean;
    standby: boolean;
    leave: boolean;
  };
  /** Months with pending items per type (from usePendingMonths). */
  pendingMonths?: {
    overtime: { month: string; count: number }[];
    standby: { month: string; count: number }[];
    leave: { month: string; count: number }[];
  };
  /** Called when a card is clicked. Receives the stat type. */
  onCardClick?: (type: PendingStatType) => void;
}

export const TLApprovalStats: React.FC<TLApprovalStatsProps> = ({
  issues,
  overtimeCount,
  standbyCount,
  leaveCount,
  isLoading,
  pendingMonths,
  onCardClick,
}) => {
  const figure = (
    type: PendingStatType,
    count: number,
    loading: boolean,
    label: string
  ): KpiStripItem => {
    const issue = issues?.[type];
    if (issue)
      return {
        id: type,
        label,
        value: issue.label === "Outdated" ? String(count) : "—",
        tone: "warning",
        ariaLabel: [label, issue.label, issue.retry ? "Retry" : ""].join(" "),
        subtext: (
          <span className="wrap-anywhere">
            {issue.label}
            {issue.retry && <span className="block underline">Retry</span>}
          </span>
        ),
        onClick: issue.retry,
      };
    const hasPendingMonths = (pendingMonths?.[type]?.length ?? 0) > 0;
    const isClickable = !!onCardClick && hasPendingMonths && !loading;
    return {
      id: type,
      label,
      value: loading ? "..." : String(count),
      ariaLabel: loading ? label + " loading" : `${label}: ${count} pending`,
      subtext: (
        <>
          Pending
          {hasPendingMonths && <span className="max-sm:hidden"> · click to jump</span>}
        </>
      ),
      onClick: isClickable ? () => onCardClick!(type) : undefined,
    };
  };

  return (
    <KpiStrip
      ariaLabel="Pending approvals"
      phoneColumns={3}
      items={[
        figure("overtime", overtimeCount, isLoading.overtime, "Overtime"),
        figure("standby", standbyCount, isLoading.standby, "Standby"),
        figure("leave", leaveCount, isLoading.leave, "Leave"),
      ]}
    />
  );
};

import React from "react";
import { cn } from "@/lib/utils";
import { KpiStrip } from "@/components/ui/KpiStrip";
import { toneFillClass } from "@/components/ui/tone";
import { SegmentedBar } from "@/components/ui/progress";
import {
  formatHoursValue,
  type HoursLogKpis,
  type HoursLogStatusFilter,
} from "./useHoursLogWorkspace";

interface HoursLogKpiStripProps {
  kpis: HoursLogKpis;
  totalLabel: string;
  totalSubtext: string;
  mixLabel: string;
  statusFilter: HoursLogStatusFilter;
  facetKeys: string[];
  onClearStatus: () => void;
  onToggleStatus: (status: Exclude<HoursLogStatusFilter, null>) => void;
  onToggleFacet: (targetKeys: string[]) => void;
}

const MIX_FILL_CLASSES = [
  toneFillClass.info,
  toneFillClass.accent,
  toneFillClass.success,
  toneFillClass.warning,
] as const;

export const HoursLogKpiStrip: React.FC<HoursLogKpiStripProps> = ({
  kpis,
  totalLabel,
  totalSubtext,
  mixLabel,
  statusFilter,
  facetKeys,
  onClearStatus,
  onToggleStatus,
  onToggleFacet,
}) => {
  const sameKeys = (a: string[], b: string[]) =>
    a.length === b.length && b.every((item) => a.includes(item));

  const mixTotal = kpis.mixSegments.reduce((sum, s) => sum + s.hours, 0);
  const entries = `${kpis.totalEntries} ${kpis.totalEntries === 1 ? "entry" : "entries"}`;

  return (
    <KpiStrip
      ariaLabel={`${totalLabel} summary metrics`}
      phoneColumns={2}
      items={[
        {
          id: "total",
          label: totalLabel,
          value: `${formatHoursValue(kpis.totalHours)}h`,
          subtext: totalSubtext,
          active: statusFilter === null,
          activeTag: entries,
          idleTag: entries,
          onClick: onClearStatus,
        },
        {
          id: "approved",
          label: "Approved hours",
          value: `${formatHoursValue(kpis.approvedHours)}h`,
          tone: "success",
          toneTag: true,
          subtext:
            kpis.totalHours > 0 ? `${kpis.approvedPercent}% payroll ready` : "0% payroll ready",
          active: statusFilter === "approved",
          activeTag: `${kpis.approvedCount} approved`,
          idleTag: `${kpis.approvedCount} approved`,
          onClick: () => onToggleStatus("approved"),
        },
        {
          id: "pending",
          label: "Pending review",
          value: `${formatHoursValue(kpis.pendingHours)}h`,
          tone: "warning",
          toneTag: true,
          subtext:
            kpis.rejectedCount > 0
              ? `${kpis.rejectedCount} rejected (${formatHoursValue(kpis.rejectedHours)}h)`
              : "Click to filter pending",
          active: statusFilter === "pending",
          activeTag: `${kpis.pendingCount} awaiting`,
          idleTag: `${kpis.pendingCount} awaiting`,
          onClick: () => onToggleStatus("pending"),
        },
        {
          id: "mix",
          content: (
            <>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-muted-foreground text-xs font-medium">{mixLabel}</span>
                <span className="text-muted-foreground text-xs">Loaded entries</span>
              </div>
              {kpis.mixSegments.length > 0 ? (
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  {kpis.mixSegments.map((seg) => {
                    const active = sameKeys(facetKeys, seg.targetKeys);
                    return (
                      <button
                        key={seg.key}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onToggleFacet(seg.targetKeys)}
                        className={cn(
                          "focus-visible:ring-ring inline-flex items-baseline gap-1 rounded px-1 py-0.5 text-left transition-colors focus-visible:ring-2 focus-visible:outline-hidden",
                          active
                            ? "bg-accent text-foreground ring-ring/40 ring-1"
                            : "hover:bg-accent/50 text-foreground"
                        )}
                      >
                        <span className="text-sm font-bold tabular-nums">
                          {formatHoursValue(seg.hours)}h
                        </span>
                        <span className="text-muted-foreground max-w-[72px] truncate text-xs font-medium">
                          {seg.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="text-muted-foreground text-sm">No entries</div>
              )}

              {/* Hairline mix bar */}
              <SegmentedBar
                segments={
                  mixTotal > 0
                    ? kpis.mixSegments.map((seg, idx) => ({
                        key: seg.key,
                        value: (seg.hours / mixTotal) * 100,
                        className: MIX_FILL_CLASSES[idx % MIX_FILL_CLASSES.length],
                      }))
                    : []
                }
              />
            </>
          ),
        },
      ]}
    />
  );
};

import React from "react";
import { cn } from "@/lib/utils";
import { toneFillClass, toneTextClass } from "@/components/ui/tone";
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

  return (
    <section
      aria-label={`${totalLabel} summary metrics`}
      className="border-border bg-card overflow-hidden rounded-xl border shadow-2xs"
    >
      <div className="divide-border/70 grid grid-cols-2 divide-x divide-y lg:grid-cols-4 lg:divide-y-0">
        {/* Cell 1: Total */}
        <button
          type="button"
          aria-pressed={statusFilter === null}
          onClick={onClearStatus}
          className={cn(
            "focus-visible:ring-ring hover:bg-accent/40 flex flex-col justify-between gap-2 p-4 text-left transition-colors focus-visible:ring-2 focus-visible:outline-hidden focus-visible:ring-inset",
            statusFilter === null && "bg-accent/20"
          )}
        >
          <div className="flex w-full items-baseline justify-between gap-2">
            <span className="text-muted-foreground text-xs font-medium">{totalLabel}</span>
            <span className="text-muted-foreground text-xs tabular-nums">
              {kpis.totalEntries} {kpis.totalEntries === 1 ? "entry" : "entries"}
            </span>
          </div>
          <div className="text-foreground text-2xl font-bold tracking-tight tabular-nums">
            {formatHoursValue(kpis.totalHours)}h
          </div>
          <div className="text-muted-foreground text-xs">{totalSubtext}</div>
        </button>

        {/* Cell 2: Approved */}
        <button
          type="button"
          aria-pressed={statusFilter === "approved"}
          onClick={() => onToggleStatus("approved")}
          className={cn(
            "focus-visible:ring-ring hover:bg-accent/40 flex flex-col justify-between gap-2 p-4 text-left transition-colors focus-visible:ring-2 focus-visible:outline-hidden focus-visible:ring-inset",
            statusFilter === "approved" && "bg-accent/35"
          )}
        >
          <div className="flex w-full items-baseline justify-between gap-2">
            <span className="text-muted-foreground text-xs font-medium">Approved hours</span>
            <span className={cn(toneTextClass.success, "text-xs font-medium tabular-nums")}>
              {kpis.approvedCount} approved
            </span>
          </div>
          <div
            className={cn(toneTextClass.success, "text-2xl font-bold tracking-tight tabular-nums")}
          >
            {formatHoursValue(kpis.approvedHours)}h
          </div>
          <div className="text-muted-foreground text-xs tabular-nums">
            {kpis.totalHours > 0 ? `${kpis.approvedPercent}% payroll ready` : "0% payroll ready"}
          </div>
        </button>

        {/* Cell 3: Pending */}
        <button
          type="button"
          aria-pressed={statusFilter === "pending"}
          onClick={() => onToggleStatus("pending")}
          className={cn(
            "focus-visible:ring-ring hover:bg-accent/40 flex flex-col justify-between gap-2 p-4 text-left transition-colors focus-visible:ring-2 focus-visible:outline-hidden focus-visible:ring-inset",
            statusFilter === "pending" && "bg-accent/35"
          )}
        >
          <div className="flex w-full items-baseline justify-between gap-2">
            <span className="text-muted-foreground text-xs font-medium">Pending review</span>
            <span className={cn(toneTextClass.warning, "text-xs font-medium tabular-nums")}>
              {kpis.pendingCount} awaiting
            </span>
          </div>
          <div
            className={cn(toneTextClass.warning, "text-2xl font-bold tracking-tight tabular-nums")}
          >
            {formatHoursValue(kpis.pendingHours)}h
          </div>
          <div className="text-muted-foreground text-xs tabular-nums">
            {kpis.rejectedCount > 0
              ? `${kpis.rejectedCount} rejected (${formatHoursValue(kpis.rejectedHours)}h)`
              : "Click to filter pending"}
          </div>
        </button>

        {/* Cell 4: Route Mix */}
        <div className="flex flex-col justify-between gap-2 p-4">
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
                    <span className="text-muted-foreground max-w-[72px] truncate text-xs font-medium uppercase">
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
          <div className="bg-muted flex h-1.5 w-full overflow-hidden rounded-full">
            {mixTotal > 0 &&
              kpis.mixSegments.map((seg, idx) => {
                const pct = (seg.hours / mixTotal) * 100;
                if (pct <= 0) return null;
                return (
                  <div
                    key={seg.key}
                    style={{ width: `${pct}%` }}
                    className={cn("h-full", MIX_FILL_CLASSES[idx % MIX_FILL_CLASSES.length])}
                  />
                );
              })}
          </div>
        </div>
      </div>
    </section>
  );
};

import React from "react";
import { KPICard } from "./KPICard";
import { GlassCard } from "@/components/ui/GlassCard";
import { Ticket, Clock, CheckCircle, TrendingUp, Gauge } from "lucide-react";
import type { MonthlyKPIComparison } from "../types/ticketKPI";

interface TicketKPIStatsProps {
  total: number;
  closed: number;
  avgRes: number | string;
  sla: number | string;
  p50?: number | string;
  p90?: number | string;
  open?: number;
  breached?: number;
  /** The month or year the figures cover. */
  periodLabel: string;
  comparison?: MonthlyKPIComparison | null;
}

const fmtHours = (v: number | string | undefined) =>
  typeof v === "number" ? `${v}h` : (v ?? "N/A");

const fmtPct = (v: number | string | undefined) => (typeof v === "number" ? `${v}%` : (v ?? "N/A"));

export const TicketKPIStats: React.FC<TicketKPIStatsProps> = ({
  total,
  closed,
  avgRes,
  sla,
  p50,
  p90,
  open,
  breached,
  periodLabel,
  comparison,
}) => (
  <GlassCard className="@container" animateOnMount={false}>
    <div className="bg-border grid grid-cols-1 gap-px @sm:grid-cols-2 @4xl:grid-cols-4">
      <div className="bg-card min-w-0 space-y-3 p-4">
        <KPICard
          embedded
          title="Total Tickets"
          value={total}
          subtitle={periodLabel}
          icon={Ticket}
          delta={comparison?.total_tickets_delta}
          deltaLabel={`vs ${comparison?.month ?? "last month"}`}
        />
        <KPICard
          embedded
          title="Tickets Closed"
          value={closed}
          subtitle={open === undefined ? periodLabel : `${open} open · ${periodLabel}`}
          icon={TrendingUp}
          delta={comparison?.closed_tickets_delta}
          deltaLabel={`vs ${comparison?.month ?? "last month"}`}
        />
      </div>
      <div className="bg-card min-w-0 p-4">
        <KPICard
          embedded
          title="Avg Resolution"
          value={fmtHours(avgRes)}
          subtitle="Per ticket"
          icon={Clock}
          delta={comparison?.avg_resolution_delta}
          deltaLabel={`vs ${comparison?.month ?? "last month"}`}
          lowerIsBetter
        />
      </div>
      <div className="bg-card min-w-0 space-y-3 p-4">
        <KPICard
          embedded
          title="Median (p50)"
          value={fmtHours(p50)}
          subtitle="Typical resolution"
          icon={Gauge}
          delta={comparison?.p50_resolution_delta}
          deltaLabel={`vs ${comparison?.month ?? "last month"}`}
          lowerIsBetter
        />
        <KPICard
          embedded
          title="90th Percentile"
          value={fmtHours(p90)}
          subtitle="Worst-case tail"
          icon={Gauge}
          delta={comparison?.p90_resolution_delta}
          deltaLabel={`vs ${comparison?.month ?? "last month"}`}
          lowerIsBetter
        />
      </div>
      <div className="bg-card min-w-0 p-4">
        <KPICard
          embedded
          title="SLA Compliance"
          value={fmtPct(sla)}
          subtitle={
            typeof sla !== "number"
              ? "No SLA data"
              : breached === undefined
                ? "On target"
                : breached === 0
                  ? "No breaches"
                  : `${breached} breached`
          }
          icon={CheckCircle}
          delta={comparison?.sla_compliance_delta}
          deltaLabel={`vs ${comparison?.month ?? "last month"}`}
        />
      </div>
    </div>
  </GlassCard>
);

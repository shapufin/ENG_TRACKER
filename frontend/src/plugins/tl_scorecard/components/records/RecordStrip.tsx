import React from "react";
import { CheckCircle2, ClipboardList, Clock } from "lucide-react";
import { MetricTile, ProgressRing } from "../scorecard/primitives";
import type { KindConfig, RecordRow } from "./recordKinds";
import { recordStripStats } from "./recordStripStats";

interface RecordStripProps {
  config: KindConfig<RecordRow>;
  /** Rows after every filter — the strip always describes what is listed. */
  rows: RecordRow[];
  /** Scope context under the Total value ("across all months", "of 12 total"). */
  totalTrend: string;
}

/** At-a-glance counts from already-loaded rows; tones match the table badges. */
export const RecordStrip: React.FC<RecordStripProps> = ({ config, rows, totalTrend }) => {
  const stats = recordStripStats(config, rows);
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <MetricTile
        label="Total"
        value={stats.total}
        tone="info"
        icon={<ClipboardList className="h-3.5 w-3.5" aria-hidden="true" />}
        subtext={totalTrend}
      />
      <MetricTile
        label="Needs attention"
        value={stats.attention}
        tone={stats.attention === 0 ? "success" : "warning"}
        icon={<Clock className="h-3.5 w-3.5" aria-hidden="true" />}
        subtext={stats.attention === 0 ? "All clear" : "Open or overdue"}
      />
      <MetricTile
        label="Completed"
        value={stats.done}
        tone="success"
        icon={<CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
        trailing={
          <ProgressRing
            percent={stats.donePct}
            tone="success"
            label={`${stats.donePct}%`}
            ariaLabel={`Completed ${stats.donePct}%`}
          />
        }
      />
    </div>
  );
};

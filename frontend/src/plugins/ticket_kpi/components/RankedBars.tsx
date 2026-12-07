import React, { useId } from "react";
import { rankBreakdown } from "../utils/rankBreakdown";

interface RankedBarsProps {
  title: string;
  data: Record<string, number>;
  /** Chart token index (1-5) for the bar fill. */
  tone: 1 | 2 | 3 | 4 | 5;
  emptyText: string;
  limit?: number;
  onValueSelect?: (value: string) => void;
}

/**
 * A ranked list of horizontal bars: label, count and share on one line, the
 * bar underneath. Replaces the pie, whose legend and repeating colours stop
 * working past five categories. Every value is also plain text, so the chart
 * never depends on colour or a hover tooltip.
 */
export const RankedBars: React.FC<RankedBarsProps> = ({
  title,
  data,
  tone,
  emptyText,
  limit = 8,
  onValueSelect,
}) => {
  const id = useId();
  const rows = rankBreakdown(data, limit);
  const max = rows.reduce((m, r) => Math.max(m, r.count), 0);
  return (
    <section className="bg-card min-w-0 space-y-3 p-4">
      <h4 className="text-base font-semibold">{title}</h4>
      {rows.length === 0 ? (
        <p className="text-muted-foreground text-sm">{emptyText}</p>
      ) : (
        <ul className="space-y-3">
          {rows.map((row, index) => {
            const countId = `${id}-${index}`;
            const content = (
              <>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span
                    className={
                      row.folded ? "text-muted-foreground truncate" : "text-foreground truncate"
                    }
                    title={row.label}
                  >
                    {row.label}
                  </span>
                  <span
                    id={countId}
                    className="text-muted-foreground shrink-0 text-xs tabular-nums"
                  >
                    <span className="text-foreground font-medium">{row.count}</span> · {row.percent}
                    %
                  </span>
                </div>
                <div
                  className="bg-muted mt-1 h-1.5 overflow-hidden rounded-full"
                  aria-hidden="true"
                >
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${max > 0 ? (row.count / max) * 100 : 0}%`,
                      backgroundColor: `hsl(var(--chart-${tone}))`,
                      opacity: row.folded ? 0.5 : 1,
                    }}
                  />
                </div>
              </>
            );
            const canFilter =
              onValueSelect &&
              row.label.trim() &&
              row.label !== "Unspecified" &&
              row.label !== "Uncategorized" &&
              !row.folded;
            return (
              <li key={row.folded ? "folded" : `value:${row.label}`}>
                {canFilter ? (
                  <button
                    type="button"
                    aria-label={`Filter ticket records by ${title}: ${row.label}`}
                    aria-describedby={countId}
                    className="hover:bg-accent focus-visible:ring-focus w-full rounded-md p-1 text-left focus-visible:ring-2 focus-visible:outline-hidden"
                    onClick={() => onValueSelect(row.label)}
                  >
                    {content}
                  </button>
                ) : (
                  <div className="p-1">{content}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};

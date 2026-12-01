import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import {
  dayGroupsFor,
  formatSegmentRange,
  formatStandbyHours,
  type DayGroupedStandbyLog,
} from "@/lib/standbyDayGroups";
import type { StandbyLog } from "@/types";
import type { AppCellContext } from "@/components/ui/tableTypes";

type Ctx = AppCellContext<StandbyLog>;

const groupOf = ({ table, row }: Ctx) =>
  dayGroupsFor(table.getRowModel().rows).get(row.original.id);

/** Date cell: renders formatted date, with graceful fallback for uncollapsed multi-segment days. */
export const StandbyDateCell = (ctx: Ctx) => {
  if (groupOf(ctx)?.continues) {
    return (
      <span
        className="text-muted-foreground text-xs whitespace-nowrap"
        aria-label="Same day as the row above"
      >
        ↳ same day
      </span>
    );
  }
  return <>{formatDateDDMMYYYY(ctx.row.original.date)}</>;
};

/** Hours badge + collapsible shift segments (collapsed by default on multi-segment rows). */
export const StandbyHoursCell = (ctx: Ctx) => {
  const log = ctx.row.original as DayGroupedStandbyLog;
  const segments = log.segments;
  const [expanded, setExpanded] = useState(false);

  if (segments && segments.length > 1) {
    const firstRange = formatSegmentRange(segments[0]);
    return (
      <div className="flex flex-col items-start gap-1 py-0.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="secondary" className="rounded-full font-mono text-xs font-semibold">
            {formatStandbyHours(log.hours)}h
          </Badge>
          <button
            type="button"
            aria-expanded={expanded}
            aria-label={`${expanded ? "Collapse" : "Expand"} ${segments.length} standby shifts`}
            onClick={(e) => {
              e.stopPropagation();
              setExpanded((prev) => !prev);
            }}
            className="text-muted-foreground hover:text-foreground inline-flex cursor-pointer items-center gap-0.5 rounded px-1 py-0.5 font-mono text-xs transition-colors focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:outline-hidden"
          >
            {expanded ? (
              <ChevronDown className="h-3 w-3 shrink-0" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-3 w-3 shrink-0" aria-hidden="true" />
            )}
            <span>
              {firstRange ? `${firstRange} +${segments.length - 1}` : `${segments.length} shifts`}
            </span>
          </button>
        </div>
        {expanded && (
          <div className="flex flex-col items-start gap-1">
            {segments.map((seg) => {
              const range = formatSegmentRange(seg);
              return (
                <span
                  key={seg.id}
                  className="border-border/60 bg-muted/50 text-muted-foreground inline-flex items-center rounded-md border px-1.5 py-0.5 font-mono text-xs whitespace-nowrap"
                >
                  {range} ({formatStandbyHours(seg.hours)}h)
                </span>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  const group = groupOf(ctx);
  const range = formatSegmentRange(log);
  return (
    <div className="flex flex-col items-start gap-0.5">
      <Badge variant="secondary" className="rounded-full font-mono text-xs font-semibold">
        {formatStandbyHours(log.hours)}h
      </Badge>
      {range && (
        <span className="text-muted-foreground font-mono text-xs whitespace-nowrap">{range}</span>
      )}
      {group?.isLast && (
        <span className="text-muted-foreground text-xs whitespace-nowrap">
          Day total {formatStandbyHours(group.total)}h
        </span>
      )}
    </div>
  );
};

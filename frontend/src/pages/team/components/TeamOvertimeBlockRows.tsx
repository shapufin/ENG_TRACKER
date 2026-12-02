import { Check, Eye, X } from "lucide-react";
import { RowActions, type RowAction } from "@/components/ui/RowActions";
import { TeamStatusLabel } from "./TeamStatusLabel";
import type { OvertimeLog, Status } from "@/types";
import type { DayGroupedOvertimeLog, OvertimeDayBlock } from "@/lib/overtimeDayGroups";

const clock = (value?: string | null) => value?.slice(0, 5) ?? null;

/** Block fields merged over the parent day row so the detail drawer gets a full record. */
const blockToRecord = (log: DayGroupedOvertimeLog, block: OvertimeDayBlock): OvertimeLog => ({
  ...log,
  id: block.id,
  start_time: block.start_time,
  end_time: block.end_time,
  hours: block.hours,
  status: block.status,
  client_name: block.client_name,
  ticket_references: block.ticket_references ?? [],
  description: block.description ?? "",
  rejection_reason: block.rejection_reason ?? "",
  is_carried_over: block.is_carried_over,
});

interface TeamOvertimeBlockRowsProps {
  log: DayGroupedOvertimeLog;
  approve: { mutate: (id: number) => void; isPending: boolean };
  onReject: (id: number) => void;
  onView: (record: OvertimeLog) => void;
}

/** Inline same-day block sub-rows (mockup "Show N blocks" expansion). */
export const TeamOvertimeBlockRows = ({
  log,
  approve,
  onReject,
  onView,
}: TeamOvertimeBlockRowsProps) => {
  const blocks = log.blocks ?? [];
  const who = log.user_full_name || log.user_name || "employee";
  return (
    <div className="space-y-1.5">
      {blocks.map((block, idx) => {
        const record = blockToRecord(log, block);
        const blockLabel = `block ${idx + 1} for ${who} on ${log.date}`;
        const actions: RowAction[] = [
          ...(block.status === "pending"
            ? [
                {
                  label: `Approve ${blockLabel}`,
                  tooltip: "Approve block",
                  icon: Check,
                  tone: "success" as const,
                  disabled: approve.isPending,
                  onClick: () => approve.mutate(block.id),
                },
                {
                  label: `Reject ${blockLabel}`,
                  tooltip: "Reject block",
                  icon: X,
                  tone: "danger" as const,
                  disabled: approve.isPending,
                  onClick: () => onReject(block.id),
                },
              ]
            : []),
          {
            label: `View ${blockLabel}`,
            tooltip: "View block",
            icon: Eye,
            onClick: () => onView(record),
          },
        ];
        const start = clock(block.start_time);
        const end = clock(block.end_time);
        return (
          <div
            key={block.id}
            className="bg-background/60 border-border/60 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border px-3 py-2"
          >
            <span className="text-muted-foreground font-mono text-xs font-semibold tabular-nums">
              Block {idx + 1}
            </span>
            <span className="font-mono text-xs font-semibold tabular-nums">
              {Number(block.hours)}h
            </span>
            {start && end && (
              <span className="text-muted-foreground font-mono text-xs tabular-nums">
                {start}-{end}
              </span>
            )}
            {block.description && (
              <span className="text-muted-foreground min-w-0 flex-1 truncate text-xs">
                {block.description}
              </span>
            )}
            {(block.ticket_references ?? []).length > 0 && (
              <span className="text-muted-foreground font-mono text-xs tabular-nums">
                {(block.ticket_references ?? []).join(", ")}
              </span>
            )}
            <TeamStatusLabel status={block.status as Status} />
            <RowActions reveal="always" appearance="boxed" actions={actions} />
          </div>
        );
      })}
    </div>
  );
};

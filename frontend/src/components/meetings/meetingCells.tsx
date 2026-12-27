/**
 * Cells shared by the meeting lists (PM Meetings page, Line Manager Meetings tab).
 * Core: PM pages may not import the plugin.
 */
import { AlertTriangle, Briefcase, UserCheck, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { toneTextClass } from "@/components/ui/tone";
import { cn } from "@/lib/utils";

export interface MeetingSignal {
  label: string;
  value: string;
}

const KINDS = {
  one_on_one: { label: "1-on-1", icon: UserCheck },
  team_meeting: { label: "Squad", icon: Users },
  tl_sync: { label: "Manager meeting", icon: Briefcase },
} as const;

export function MeetingKindLabel({ kind }: { kind: string | null }) {
  const entry = KINDS[kind as keyof typeof KINDS];
  if (!entry) return <span className="text-muted-foreground text-xs">Meeting</span>;
  const Icon = entry.icon;
  return (
    <span className="text-foreground inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap">
      <Icon className="text-primary h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {entry.label}
    </span>
  );
}

/** The server words its pulses as `4/5`; the list shows the leading number. */
const PULSES: Record<string, string> = {
  "Workload pulse": "W",
  "Autonomy pulse": "A",
  "Motivation pulse": "M",
  "Team pulse": "Team pulse ",
};
const LOAD_LABEL = "Standby and overtime load";

export function MeetingSignals({ signals }: { signals: MeetingSignal[] }) {
  const pulses = signals.filter((signal) => signal.label in PULSES);
  const load = signals.find((signal) => signal.label === LOAD_LABEL);
  const idleRisk = signals.some((signal) => signal.value === "IDLE risk");
  if (pulses.length === 0 && !load && !idleRisk) {
    return <span className="text-muted-foreground text-xs">—</span>;
  }
  const full = signals.map((signal) => `${signal.label}: ${signal.value}`).join(", ");
  return (
    <div className="space-y-0.5 text-xs" title={full}>
      <span className="sr-only">{full}</span>
      <div aria-hidden="true">
        {pulses.length > 0 && (
          <p className="text-foreground font-mono tabular-nums">
            {pulses
              .map((signal) => `${PULSES[signal.label]}${signal.value.split("/")[0]}`)
              .join(" · ")}
          </p>
        )}
        {load && (
          <p className="text-muted-foreground">
            Standby:{" "}
            <span className={cn("font-medium", load.value !== "Normal" && toneTextClass.warning)}>
              {load.value}
            </span>
          </p>
        )}
        {idleRisk && <p className={cn("font-medium", toneTextClass.warning)}>IDLE risk</p>}
      </div>
    </div>
  );
}

export function OpenActionsCell({ count, escalations }: { count: number; escalations: number }) {
  return (
    <span className="inline-flex items-center justify-end gap-1.5">
      <span
        className={cn(
          "font-mono text-xs font-semibold tabular-nums",
          count === 0 ? "text-muted-foreground" : "text-foreground"
        )}
      >
        {count}
      </span>
      {escalations > 0 && (
        <Badge variant="outline" className={cn("gap-1", toneTextClass.danger)}>
          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
          {escalations} escalated
        </Badge>
      )}
    </span>
  );
}

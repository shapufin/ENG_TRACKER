import React from "react";
import { Badge } from "@/components/ui/badge";
import { toneSurfaceClass } from "@/components/ui/tone";
import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import { cn } from "@/lib/utils";
import type { TeamMemberSummary } from "../../types/tlScorecard";
import { ONE_ON_ONE_STATUS_LABEL, ONE_ON_ONE_STATUS_TONE } from "./oneOnOneMeta";
import { EPR_STEPS, eprStageDone, eprStagesDone } from "./teamMeta";

/** Governance chips for one member; empty when nothing is open. */
export const GovernanceBadges: React.FC<{ member: TeamMemberSummary }> = ({ member }) => {
  const { governance } = member;
  const chips: { key: string; label: string; tone: "danger" | "warning" | "accent" }[] = [];
  if (governance.open_pip) chips.push({ key: "pip", label: "PIP", tone: "danger" });
  if (governance.open_idle_flags > 0)
    chips.push({ key: "idle", label: `Idle x ${governance.open_idle_flags}`, tone: "warning" });
  if (governance.open_absences > 0)
    chips.push({ key: "absence", label: `Absence x ${governance.open_absences}`, tone: "warning" });
  if (governance.pending_promotion)
    chips.push({ key: "promotion", label: "Promotion", tone: "accent" });
  if (chips.length === 0) return <span className="text-muted-foreground text-xs">Clear</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {chips.map((chip) => (
        <Badge
          key={chip.key}
          variant="outline"
          className={cn("text-xs font-normal", toneSurfaceClass[chip.tone])}
        >
          {chip.label}
        </Badge>
      ))}
    </div>
  );
};

/** The next recurring 1-on-1 date and whether it is due; "Not set" without a schedule. */
export const NextOneOnOne: React.FC<{ member: TeamMemberSummary }> = ({ member }) => {
  const plan = member.meetings.plan;
  if (!plan) return <span className="text-muted-foreground text-xs">Not set</span>;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="tabular-nums">{formatDateDDMMYYYY(plan.next_due_on)}</span>
      <Badge
        variant="outline"
        className={cn("text-xs font-normal", toneSurfaceClass[ONE_ON_ONE_STATUS_TONE[plan.status]])}
      >
        {ONE_ON_ONE_STATUS_LABEL[plan.status]}
      </Badge>
    </div>
  );
};

/** Three dots, one per EPR stage; the text is what screen readers announce. */
export const EprStepper: React.FC<{ member: TeamMemberSummary }> = ({ member }) => {
  const doneCount = eprStagesDone(member.epr);
  return (
    <div className="flex items-center gap-1.5" title={`${member.epr.year} EPR`}>
      {EPR_STEPS.map((step) => (
        <span
          key={step.stage}
          aria-hidden="true"
          className={cn(
            "h-2.5 w-2.5 rounded-full border",
            eprStageDone(member.epr, step.stage)
              ? toneSurfaceClass.success
              : toneSurfaceClass.neutral
          )}
        />
      ))}
      <span className="sr-only">{`${doneCount} of ${EPR_STEPS.length} EPR stages done`}</span>
      <span aria-hidden="true" className="text-muted-foreground text-xs tabular-nums">
        {doneCount}/{EPR_STEPS.length}
      </span>
    </div>
  );
};

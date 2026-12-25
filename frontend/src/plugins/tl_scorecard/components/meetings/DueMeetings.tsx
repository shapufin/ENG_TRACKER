import React, { useId, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CalendarCheck2, NotebookPen, Play, SkipForward, Users } from "lucide-react";
import { toast } from "sonner";
import { UserAvatar } from "@/components/calendar/UserAvatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { touchTarget } from "@/components/ui/controlSurface";
import { EmptyState } from "@/components/ui/EmptyState";
import { IconWell } from "@/components/ui/IconWell";
import { toneSurfaceClass } from "@/components/ui/tone";
import {
  currentBusinessDateISO,
  formatDateDDMMYYYY,
  toLocalISODate,
} from "@/lib/date-format-utils";
import { cn } from "@/lib/utils";
import { refreshScorecard } from "../../hooks/refreshScorecard";
import { tlScorecardService } from "../../services/tlScorecardService";
import type {
  MeetingKind,
  MeetingPlan,
  OneOnOneStatus,
  TeamMemberSummary,
} from "../../types/tlScorecard";
import { avatarSeed } from "../avatarSeed";
import { errorMessage } from "../records/errorMessage";
import { SCORECARD_CARD_CLASS } from "../scorecard/primitives";
import { ONE_ON_ONE_STATUS_LABEL, ONE_ON_ONE_STATUS_TONE } from "../team/oneOnOneMeta";
import { SkipOneOnOneDialog } from "../team/SkipOneOnOneDialog";
import { MEETING_NOUN } from "./meetingMeta";
import { useStartMeeting } from "./useStartMeeting";

interface Slot {
  kind: MeetingKind;
  /** The employee, the squad or the Manager. */
  target: number;
  /** The recurring plan of a squad or Manager meeting. */
  plan?: number;
  name: string;
  dueOn: string;
  status: OneOnOneStatus;
  cadence: string;
}

const DAYS_AHEAD = 7;

/** Every planned slot that is overdue, due today or within a week; the oldest first. */
function dueSlots(members: TeamMemberSummary[], plans: MeetingPlan[]): Slot[] {
  const last = new Date(`${currentBusinessDateISO()}T00:00:00`);
  last.setDate(last.getDate() + DAYS_AHEAD);
  const limit = toLocalISODate(last);
  const oneOnOnes = members.flatMap(({ id, full_name, meetings: { plan } }): Slot[] =>
    plan
      ? [
          {
            kind: "one_on_one",
            target: id,
            name: full_name,
            dueOn: plan.next_due_on,
            status: plan.status,
            cadence: plan.cadence_display,
          },
        ]
      : []
  );
  const others = plans.flatMap((plan): Slot[] => {
    const target = plan.team ?? plan.counterparty;
    if (plan.status === "inactive" || !plan.next_due_on || target === null) return [];
    return [
      {
        kind: plan.meeting_type,
        target,
        plan: plan.id,
        name: plan.with_name,
        dueOn: plan.next_due_on,
        status: plan.status,
        cadence: plan.cadence_display,
      },
    ];
  });
  return [...oneOnOnes, ...others]
    .filter((slot) => slot.dueOn <= limit)
    .sort((a, b) => a.dueOn.localeCompare(b.dueOn));
}

interface DueMeetingsProps {
  members: TeamMemberSummary[];
  plans: MeetingPlan[];
  /** A Manager meeting has no template yet: it is logged with the old form. */
  onLogManagerMeeting: (manager: number, dueOn: string) => void;
}

export const DueMeetings: React.FC<DueMeetingsProps> = ({
  members,
  plans,
  onLogManagerMeeting,
}) => {
  const id = useId();
  const client = useQueryClient();
  const start = useStartMeeting();
  const [skipping, setSkipping] = useState<Slot | null>(null);
  const skip = useMutation({
    mutationFn: async ({
      slot,
      reason,
      allDue,
    }: {
      slot: Slot;
      reason: string;
      allDue: boolean;
    }) => {
      if (slot.plan !== undefined)
        await tlScorecardService.skipMeetingPlan(slot.plan, reason, allDue);
      else
        await tlScorecardService.skipOneOnOne({
          employee: slot.target,
          reason,
          ...(allDue ? { all_due: true } : {}),
        });
    },
    onSuccess: () => {
      toast.success("Skipped");
      refreshScorecard(client, "team-members", "meeting-plans", "scorecard");
    },
    onError: (error) => toast.error(errorMessage(error)),
    meta: { silentError: true },
  });
  const slots = dueSlots(members, plans);

  return (
    <section aria-labelledby={id} className="space-y-3">
      <h2 id={id} className="text-base font-semibold tracking-tight">
        Due now and next
      </h2>
      <div className={cn(SCORECARD_CARD_CLASS, "overflow-hidden p-0")}>
        {slots.length === 0 ? (
          <EmptyState
            icon={CalendarCheck2}
            size="sm"
            tone="success"
            title="Nothing due this week"
            description="Meetings on a schedule show up here a week ahead."
          />
        ) : (
          <ul className="divide-line-subtle divide-y">
            {slots.map((slot) => {
              const due = slot.status !== "upcoming";
              const label = `${MEETING_NOUN[slot.kind].toLowerCase()} with ${slot.name}`;
              return (
                <li
                  key={`${slot.kind}-${slot.target}`}
                  className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3"
                >
                  {slot.kind === "team_meeting" ? (
                    <IconWell tone="info" size="md">
                      <Users className="h-4 w-4" />
                    </IconWell>
                  ) : (
                    <UserAvatar name={slot.name} size="md" colorSeed={avatarSeed(slot.name)} />
                  )}
                  <div className="min-w-0 flex-1 basis-40">
                    <h3 className="truncate text-sm font-medium">{slot.name}</h3>
                    <p className="text-muted-foreground text-xs">
                      {MEETING_NOUN[slot.kind]} · {slot.cadence}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs tabular-nums">{formatDateDDMMYYYY(slot.dueOn)}</span>
                    <Badge
                      variant="outline"
                      className={cn(
                        "text-xs font-normal",
                        toneSurfaceClass[ONE_ON_ONE_STATUS_TONE[slot.status]]
                      )}
                    >
                      {ONE_ON_ONE_STATUS_LABEL[slot.status]}
                    </Badge>
                  </div>
                  <div className="ml-auto flex items-center gap-1.5">
                    {due && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="control-sm"
                        className={touchTarget}
                        aria-label={`Skip ${label}`}
                        onClick={() => setSkipping(slot)}
                      >
                        <SkipForward className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                        Skip
                      </Button>
                    )}
                    {slot.kind === "tl_sync" ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="control-sm"
                        className={touchTarget}
                        aria-label={`Log ${label}`}
                        onClick={() => onLogManagerMeeting(slot.target, slot.dueOn)}
                      >
                        <NotebookPen className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                        Log
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant={due ? "default" : "outline"}
                        size="control-sm"
                        className={touchTarget}
                        aria-label={`Start ${label}`}
                        disabled={start.isPending}
                        onClick={() =>
                          start.mutate(
                            slot.kind === "one_on_one"
                              ? { meeting_type: "one_on_one", counterparty: slot.target }
                              : { meeting_type: "team_meeting", team: slot.target }
                          )
                        }
                      >
                        <Play className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                        Start
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {skipping && (
        <SkipOneOnOneDialog
          open
          onOpenChange={(open) => !open && setSkipping(null)}
          employeeName={skipping.name}
          dueOn={skipping.dueOn}
          overdue={skipping.status === "overdue"}
          title={`Skip this ${MEETING_NOUN[skipping.kind].toLowerCase()}`}
          description={`${skipping.name}, due ${formatDateDDMMYYYY(skipping.dueOn)}. A skipped meeting moves the schedule on but does not count as held.`}
          submitLabel="Skip meeting"
          reasonPlaceholder="Why this meeting will not happen..."
          allDueLabel="Skip every overdue one"
          onSkip={async (reason, allDue) => {
            await skip.mutateAsync({ slot: skipping, reason, allDue });
          }}
        />
      )}
    </section>
  );
};

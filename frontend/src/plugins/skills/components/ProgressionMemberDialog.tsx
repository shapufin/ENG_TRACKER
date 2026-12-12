/**
 * One team member's skill progression for the year. Read-only; synced from the Skills Matrix.
 */
import React from "react";
import { Calendar, Layers, Minus, Plus, TrendingDown, TrendingUp } from "lucide-react";
import { UserAvatar } from "@/components/calendar/UserAvatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toneTextClass } from "@/components/ui/tone";
import { cn } from "@/lib/utils";
import { useSkillLevelLabels } from "../hooks/useSkillsQueries";
import type { ProgressionEvent, ProgressionMember } from "../services/skillsService";
import { resolveLevelLabel } from "../utils/proficiencyLevels";

export interface ProgressionMemberDialogProps {
  member: ProgressionMember | null;
  year: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const EVENT_ICON: Record<ProgressionEvent["kind"], React.ReactNode> = {
  gain: (
    <span className="bg-muted text-foreground inline-flex size-8 items-center justify-center rounded-md">
      <TrendingUp aria-hidden="true" className={`size-4 ${toneTextClass.success}`} />
    </span>
  ),
  drop: (
    <span className="bg-muted text-foreground inline-flex size-8 items-center justify-center rounded-md">
      <TrendingDown aria-hidden="true" className={`size-4 ${toneTextClass.warning}`} />
    </span>
  ),
  added: (
    <span className="bg-muted text-foreground inline-flex size-8 items-center justify-center rounded-md">
      <Plus aria-hidden="true" className="text-muted-foreground size-4" />
    </span>
  ),
  removed: (
    <span className="bg-muted text-foreground inline-flex size-8 items-center justify-center rounded-md">
      <Minus aria-hidden="true" className="text-muted-foreground size-4" />
    </span>
  ),
};

export const ProgressionMemberDialog: React.FC<ProgressionMemberDialogProps> = ({
  member,
  year,
  open,
  onOpenChange,
}) => {
  const labelsQuery = useSkillLevelLabels();
  if (!member) return null;

  const labels = labelsQuery.data;
  const levelText = (level: number | null) =>
    level === null ? "None" : resolveLevelLabel(level, labels);
  const displayName = member.full_name || member.name || `Member ${member.user_id}`;
  const username = member.username || member.name || "";
  const events = member.events ?? [];
  const baseline = member.baseline_skills ?? [];
  const subtitle = [
    `@${username}`,
    member.code ? ` · ${member.code}` : "",
    ` · ${member.first_rating_date ? `Tracked since ${member.first_rating_date}` : "No baseline snapshot yet"}`,
  ].join("");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <UserAvatar size="md" colorSeed={member.user_id} name={displayName} />
            <div className="min-w-0">
              <DialogTitle className="truncate">{displayName}</DialogTitle>
              <DialogDescription>{subtitle}</DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <DialogBody className="flex flex-col gap-4">
          <div className="grid grid-cols-3 gap-2.5">
            <div className="bg-surface-sunken border-line-subtle rounded-lg border p-3">
              <p className="text-muted-foreground text-xs">{`Gained (${year})`}</p>
              <p
                className={cn(
                  "text-xl font-bold tabular-nums",
                  member.gains > 0 ? toneTextClass.success : "text-foreground"
                )}
              >
                {`+${member.gains}`}
              </p>
            </div>
            <div className="bg-surface-sunken border-line-subtle rounded-lg border p-3">
              <p className="text-muted-foreground text-xs">Dropped</p>
              <p className="text-foreground text-xl font-bold tabular-nums">{member.drops}</p>
            </div>
            <div className="bg-surface-sunken border-line-subtle rounded-lg border p-3">
              <p className="text-muted-foreground text-xs">{`Certified (${year})`}</p>
              <p className="text-foreground text-xl font-bold tabular-nums">{member.certified}</p>
            </div>
          </div>

          <section aria-label={`${year} progression history`} className="flex flex-col gap-2">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-foreground text-sm font-semibold">{`${year} progression history`}</h3>
              <p className="text-muted-foreground text-xs">
                {`${events.length} ${events.length === 1 ? "change" : "changes"}`}
              </p>
            </div>
            {events.length === 0 ? (
              <p className="text-muted-foreground text-sm">{`No changes recorded in ${year}.`}</p>
            ) : (
              <ul className="flex flex-col">
                {events.map((event, index) => (
                  <li
                    key={`${event.skill_id}-${event.date}-${index}`}
                    className="border-line-subtle flex items-center justify-between gap-3 border-t py-2 first:border-t-0"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      {EVENT_ICON[event.kind]}
                      <div className="min-w-0">
                        <p className="text-foreground truncate text-sm font-medium">{event.name}</p>
                        <p className="text-muted-foreground truncate text-xs">
                          {`${event.category} · ${levelText(event.old_level)} → ${levelText(event.new_level)}`}
                        </p>
                      </div>
                    </div>
                    <div className="text-muted-foreground flex shrink-0 flex-col items-end text-xs">
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Calendar aria-hidden="true" className="size-3.5" />
                        {event.date}
                      </span>
                      <span>Skills Matrix</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-label="Baseline skills tracked" className="flex flex-col gap-2">
            <h3 className="text-foreground flex items-center gap-2 text-sm font-semibold">
              <Layers aria-hidden="true" className="size-4" />
              {`Baseline skills tracked${member.first_rating_date ? ` (since ${member.first_rating_date})` : ""}`}
            </h3>
            {baseline.length === 0 ? (
              <p className="text-muted-foreground text-sm">No baseline skills recorded.</p>
            ) : (
              <ul className="flex flex-wrap gap-1.5">
                {baseline.map((skill) => (
                  <li
                    key={skill.skill_id}
                    className="bg-muted text-foreground rounded-md px-2.5 py-1 text-xs"
                  >
                    {skill.name}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </DialogBody>

        <DialogFooter className="justify-between">
          <p className="text-muted-foreground text-xs">Read-only · synced from Skills Matrix</p>
          <Button variant="outline" size="control-sm" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

import React, { useEffect, useRef } from "react";
import { CircleDashed, UserCheck, UserPlus, UserX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/Chip";
import { touchTarget } from "@/components/ui/controlSurface";
import { toneSurfaceClass } from "@/components/ui/tone";
import { cn } from "@/lib/utils";
import type { FieldsProps } from "./MeetingEditor";
import { ABSENCE_REASONS, ROLE_LABELS, attendanceText } from "./meetingMeta";

const LOOK = {
  unknown: { icon: CircleDashed, tone: "neutral" },
  present: { icon: UserCheck, tone: "success" },
  absent: { icon: UserX, tone: "warning" },
} as const;
const NAME =
  "focus-visible:ring-ring inline-flex h-[var(--control-h-sm)] items-center gap-1.5 rounded-[var(--control-radius)] border px-2.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-hidden disabled:cursor-not-allowed motion-reduce:transition-none pointer-coarse:min-h-11";

/** One click: present; the next: absent, with a general reason. */
export const AttendanceField: React.FC<
  Pick<FieldsProps, "meeting" | "value" | "set" | "readOnly">
> = ({ meeting, value, set, readOnly }) => {
  const people = meeting.attendees.map((person) => ({
    ...person,
    ...value(`attendance.${person.user}`),
  }));
  const invited = meeting.guests.filter(
    (guest) => !people.some((person) => person.user === guest.user)
  );
  const present = people.filter((person) => person.attended).length;
  const absent = people.filter((person) => person.attended === false);
  const unknown = people.filter((person) => person.attended === null);
  // Only members are marked in bulk; an HBPR or PM stays "not recorded" until somebody decides.
  const unknownMembers = unknown.filter((person) => person.role === "member");

  // "Mark the rest present" and "Add" go away when they are clicked, a guest only once saved.
  const names = useRef<HTMLDivElement>(null);
  const focusNext = useRef<number | null>(null);
  useEffect(() => {
    const button =
      focusNext.current !== null &&
      names.current?.querySelector<HTMLElement>(`[data-person="${focusNext.current}"]`);
    if (!button) return;
    focusNext.current = null;
    // Not away from somebody who has gone on to another field.
    if (document.activeElement === document.body) button.focus();
  });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-baseline gap-2">
          <span className="text-sm font-medium">Attendance</span>
          <span className="text-muted-foreground text-xs tabular-nums">
            {present} present, {absent.length} absent
          </span>
        </div>
        {!readOnly && unknownMembers.length > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="control-xs"
            className={touchTarget}
            onClick={() => {
              focusNext.current = unknownMembers[0].user;
              unknownMembers.forEach((person) =>
                set(`attendance.${person.user}`, { attended: true, absence_reason: "" })
              );
            }}
          >
            Mark the rest present
          </Button>
        )}
      </div>
      {/* Not a list of toggles: a name has three states, so its label says which. */}
      <div ref={names} role="group" aria-label="Attendance" className="flex flex-wrap gap-1.5">
        {people.map((person) => {
          const state =
            person.attended === null ? "unknown" : person.attended ? "present" : "absent";
          const { icon: Icon, tone } = LOOK[state];
          const role = ROLE_LABELS[person.role];
          return (
            <button
              key={person.user}
              type="button"
              data-person={person.user}
              aria-label={`${person.name}${role ? ` (${role})` : ""}: ${attendanceText(person)}`}
              className={cn(NAME, toneSurfaceClass[tone])}
              onClick={() =>
                set(`attendance.${person.user}`, { attended: !person.attended, absence_reason: "" })
              }
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              {person.name}
              {role && <span className="font-normal">· {role}</span>}
            </button>
          );
        })}
        {(readOnly ? [] : invited).map((guest) => (
          <button
            key={guest.user}
            type="button"
            className={cn(
              NAME,
              "border-control-edge text-muted-foreground hover:text-foreground border-dashed"
            )}
            onClick={() => {
              focusNext.current = guest.user;
              set(`attendance.${guest.user}`, { attended: true, absence_reason: "" });
            }}
          >
            <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
            Add {ROLE_LABELS[guest.role] ?? "member"}: {guest.name}
          </button>
        ))}
      </div>
      {absent.map((person) => (
        <div
          key={person.user}
          role="group"
          aria-label={`Why ${person.name} was absent`}
          className="flex flex-wrap items-center gap-1.5"
        >
          <span className="mr-1 text-xs font-medium">{person.name}</span>
          {ABSENCE_REASONS.map((reason) => (
            <Chip
              key={reason.value}
              pressed={person.absence_reason === reason.value}
              className={touchTarget}
              onClick={() =>
                set(`attendance.${person.user}`, {
                  attended: false,
                  absence_reason: person.absence_reason === reason.value ? "" : reason.value,
                })
              }
            >
              {reason.label}
            </Chip>
          ))}
        </div>
      ))}
    </div>
  );
};

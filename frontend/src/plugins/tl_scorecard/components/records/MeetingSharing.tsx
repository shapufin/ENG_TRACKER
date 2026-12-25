import React, { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import { cn } from "@/lib/utils";
import { useDialogFocus } from "../../hooks/useDialogFocus";
import { tlScorecardService } from "../../services/tlScorecardService";
import type { Meeting, MeetingReaders, MeetingShareRole } from "../../types/tlScorecard";
import { errorMessage } from "./errorMessage";

const SHARE_ROLES: { role: MeetingShareRole; label: string }[] = [
  { role: "project_manager", label: "Project Manager" },
  { role: "hbpr", label: "HBPR" },
];

/**
 * The organizer's controls for who besides the employee or the squad reads the minutes. A
 * share is one click; stopping is confirmed, because copies already taken stay out.
 */
export const MeetingSharing: React.FC<{
  meeting: Pick<Meeting, "id" | "meeting_type" | "shared_at" | "pm_note">;
  className?: string;
}> = ({ meeting, className }) => {
  const isSquad = meeting.meeting_type === "team_meeting";
  const noun = isSquad ? "squad meeting" : "1-on-1";
  // The HBPR reads shared squad minutes anyway.
  const roles = isSquad ? SHARE_ROLES.filter((row) => row.role !== "hbpr") : SHARE_ROLES;
  const queryClient = useQueryClient();
  const idPrefix = useId();
  const [stopping, setStopping] = useState<{ role: MeetingShareRole; name: string } | null>(null);
  const focusAfterRef = useDialogFocus(stopping !== null);
  const queryKey = ["tl-scorecard", "meeting-readers", meeting.id];
  const readers = useQuery({
    queryKey,
    queryFn: async () => (await tlScorecardService.getMeetingReaders(meeting.id)).data,
    // The section shows the failure and a retry itself.
    meta: { silentError: true },
    retry: false,
  });
  const update = (data: MeetingReaders) => queryClient.setQueryData(queryKey, data);
  const share = useMutation({
    mutationFn: async (role: MeetingShareRole) =>
      (await tlScorecardService.shareMeetingWith(meeting.id, role)).data,
    onSuccess: (data) => {
      update(data);
      toast.success(isSquad ? "Squad minutes shared" : "1-on-1 shared");
    },
    // The pairing or the minutes may have changed under us.
    onError: () => queryClient.invalidateQueries({ queryKey }),
    // Shown in the section, next to the button that failed.
    meta: { silentError: true },
  });
  const stop = useMutation({
    mutationFn: async (role: MeetingShareRole) =>
      (await tlScorecardService.stopSharingMeeting(meeting.id, role)).data,
    onSuccess: (data) => {
      update(data);
      setStopping(null);
      toast.success("Sharing stopped");
    },
    onError: () => queryClient.invalidateQueries({ queryKey }),
    meta: { silentError: true },
  });

  return (
    <section
      aria-labelledby={`${idPrefix}-title`}
      className={cn("border-line-subtle overflow-hidden rounded-lg border", className)}
    >
      <div className="border-line-subtle bg-muted/40 border-b px-3.5 py-2">
        <h3 id={`${idPrefix}-title`} className="text-foreground text-xs font-semibold">
          Who can read this {noun}
        </h3>
      </div>
      <div className="space-y-3 px-3.5 py-3">
        {isSquad && (
          <p className="text-muted-foreground text-xs">
            {meeting.shared_at
              ? "Your squad and its HBPR can read the minutes."
              : "Your squad and its HBPR read the minutes once you share them with the squad."}
          </p>
        )}
        {readers.isPending && (
          <p className="text-muted-foreground text-sm" aria-busy="true">
            Checking who can read it…
          </p>
        )}
        {readers.isError && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p role="alert" className="text-tone-danger-text text-sm">
              Could not check who can read it.
            </p>
            <Button type="button" variant="outline" size="sm" onClick={() => readers.refetch()}>
              Try again
            </Button>
          </div>
        )}
        {readers.data &&
          roles.map(({ role, label }) => {
            const reader = readers.data[role];
            const statusId = `${idPrefix}-${role}`;
            const blocked = !meeting.shared_at
              ? `Give the minutes to the ${isSquad ? "squad" : "employee"} first.`
              : !reader
                ? "Nobody can receive it in this role today."
                : null;
            const noteId =
              role === "project_manager" && !isSquad && !blocked && meeting.pm_note?.trim()
                ? `${statusId}-note`
                : undefined;
            return (
              <div key={role} className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{label}</p>
                  <p id={statusId} className="text-muted-foreground text-xs break-words">
                    {reader?.shared_at
                      ? `${reader.name} can read it, shared ${formatDateDDMMYYYY(reader.shared_at)}.`
                      : (blocked ?? `${reader?.name} cannot read it yet.`)}
                  </p>
                  {noteId && (
                    <p id={noteId} className="text-muted-foreground text-xs">
                      They also read your note for them.
                    </p>
                  )}
                </div>
                {reader?.shared_at ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-11 sm:min-h-9"
                    aria-label={`Stop sharing with ${label}`}
                    onClick={(event) => {
                      focusAfterRef.current = event.currentTarget;
                      stop.reset();
                      setStopping({ role, name: reader.name });
                    }}
                  >
                    Stop sharing
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    className="min-h-11 sm:min-h-9"
                    disabled={Boolean(blocked) || share.isPending}
                    aria-describedby={noteId ? `${statusId} ${noteId}` : statusId}
                    onClick={() => share.mutate(role)}
                  >
                    Share with {label}
                  </Button>
                )}
              </div>
            );
          })}
        {share.isError && (
          <p role="alert" className="text-tone-danger-text text-sm">
            {errorMessage(share.error)}
          </p>
        )}
      </div>
      {stopping && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setStopping(null)}
          title={`Stop sharing with ${stopping.name}?`}
          description={`This ${noun} leaves their lists and exports at once. Files already downloaded and alerts already sent cannot be recalled. The ${isSquad ? "squad" : "employee"} keeps the minutes.`}
          variant="destructive"
          confirmLabel="Stop sharing"
          isConfirming={stop.isPending}
          onConfirm={() => stop.mutate(stopping.role)}
          contextSlot={
            stop.isError ? (
              <p role="alert" className="text-tone-danger-text text-sm">
                {errorMessage(stop.error)}
              </p>
            ) : undefined
          }
        />
      )}
    </section>
  );
};

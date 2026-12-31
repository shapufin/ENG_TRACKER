import React, { useId, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import { cn } from "@/lib/utils";
import { useDialogFocus } from "../../hooks/useDialogFocus";
import { useNow } from "../../hooks/useNow";
import { meetingReadersKey, useMeetingReaders } from "../../hooks/useMeetingReaders";
import { tlScorecardService } from "../../services/tlScorecardService";
import type { Meeting, MeetingReaders, MeetingShareRole } from "../../types/tlScorecard";
import { meetingType, releaseReadersNote } from "../meetings/meetingTypes";
import { errorMessage } from "./errorMessage";

const SHARE_ROLES: { role: MeetingShareRole; label: string }[] = [
  { role: "project_manager", label: "Project Manager" },
];

const squadStatus = ({ project_manager: reader }: MeetingReaders, pending: boolean) => {
  if (!reader) return "No Project Manager paired.";
  if (reader.shared_at) return `Shared with ${reader.name}.`;
  return pending
    ? `${reader.name} gets the report at its deadline.`
    : `${reader.name} cannot read these minutes.`;
};

/**
 * Who besides the employee or the squad reads the minutes. A 1-on-1 is given to the Project
 * Manager here: a share is one click; stopping is confirmed, because copies already taken stay
 * out. Squad minutes reach them with the one Share, so here it says whether they did and can only stop it.
 */
export const MeetingSharing: React.FC<{
  meeting: Pick<Meeting, "id" | "meeting_type" | "shared_at" | "pm_note" | "finalised_at"> & {
    release_due_at?: string | null;
  };
  className?: string;
}> = ({ meeting, className }) => {
  const { noun, heldWith, shareRoles, readersNote, handShareNote, hasPmNote } = meetingType(
    meeting.meeting_type
  );
  const { release_due_at: due, finalised_at, shared_at } = meeting;
  const now = useNow();
  const squadNote =
    due && heldWith === "squad"
      ? releaseReadersNote({ release_due_at: due, finalised_at, shared_at }, now)
      : readersNote?.[shared_at ? "shared" : "notShared"];
  /** The report has not been released yet, and will be. */
  const pending = Boolean(due && !finalised_at && now.getTime() < Date.parse(due));
  const roles = SHARE_ROLES.filter((row) => shareRoles.includes(row.role));
  const queryClient = useQueryClient();
  const idPrefix = useId();
  const [stopping, setStopping] = useState<{ role: MeetingShareRole; name: string } | null>(null);
  const focusAfterRef = useDialogFocus(stopping !== null);
  const queryKey = meetingReadersKey(meeting.id);
  const readers = useMeetingReaders(meeting.id);
  const update = (data: MeetingReaders) => queryClient.setQueryData(queryKey, data);
  const share = useMutation({
    mutationFn: async ({ role, id }: { role: MeetingShareRole; id: number }) =>
      (await tlScorecardService.shareMeetingWith(meeting.id, role, id)).data,
    onSuccess: (data) => {
      update(data);
      toast.success("1-on-1 shared");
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

  const askToStop = (
    event: React.MouseEvent<HTMLButtonElement>,
    role: MeetingShareRole,
    name: string
  ) => {
    focusAfterRef.current = event.currentTarget;
    stop.reset();
    setStopping({ role, name });
  };
  const pm = readers.data?.project_manager;

  return (
    <section
      aria-labelledby={`${idPrefix}-title`}
      className={cn("border-line-subtle overflow-hidden rounded-lg border", className)}
    >
      <div className="border-border bg-muted/40 border-b px-3.5 py-2">
        <h3 id={`${idPrefix}-title`} className="text-foreground text-xs font-semibold">
          Who can read this {noun}
        </h3>
      </div>
      <div className="space-y-3 px-3.5 py-3">
        {squadNote && <p className="text-muted-foreground text-xs">{squadNote}</p>}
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
        {readers.data && heldWith === "squad" && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm break-words">{squadStatus(readers.data, pending)}</p>
            {pm?.shared_at && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="-ml-3 min-h-11 sm:min-h-9"
                onClick={(event) => askToStop(event, "project_manager", pm.name)}
              >
                Stop sharing with {pm.name}
              </Button>
            )}
          </div>
        )}
        {readers.data &&
          roles.map(({ role, label }) => {
            const reader = readers.data[role];
            const statusId = `${idPrefix}-${role}`;
            const hasGrant = Boolean(
              reader?.shared_at || readers.data.active_grant_roles?.includes(role)
            );
            const blocked =
              readers.data.sharing_blocked_reason ??
              (!meeting.shared_at
                ? `Give the minutes to the ${heldWith} first.`
                : !reader
                  ? "Nobody can receive it in this role today."
                  : null);
            const noteId =
              role === "project_manager" && !hasPmNote && !blocked && meeting.pm_note?.trim()
                ? `${statusId}-note`
                : undefined;
            return (
              <div key={role} className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{label}</p>
                  <p id={statusId} className="text-muted-foreground text-xs break-words">
                    {reader?.shared_at
                      ? `${reader.name} can read it, shared ${formatDateDDMMYYYY(reader.shared_at)}.`
                      : hasGrant
                        ? "Sharing is suspended. You can stop this grant."
                        : (blocked ?? `${reader?.name} cannot read it yet.`)}
                  </p>
                  {handShareNote && !hasGrant && !blocked && (
                    <p id={`${statusId}-gets`} className="text-muted-foreground text-xs">
                      {handShareNote}
                    </p>
                  )}
                  {noteId && (
                    <p id={noteId} className="text-muted-foreground text-xs">
                      They also read your note for them.
                    </p>
                  )}
                </div>
                {hasGrant ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-11 sm:min-h-9"
                    aria-label={`Stop sharing with ${label}`}
                    onClick={(event) =>
                      askToStop(event, role, reader?.shared_at ? reader.name : label)
                    }
                  >
                    Stop sharing
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    className="min-h-11 sm:min-h-9"
                    disabled={Boolean(blocked) || share.isPending || readers.isFetching}
                    aria-describedby={[
                      statusId,
                      handShareNote && !blocked && `${statusId}-gets`,
                      noteId,
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    onClick={() => reader && share.mutate({ role, id: reader.id })}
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
          description={`Their access to these minutes ends immediately. A separate Project Manager note may still be available. Files already downloaded and alerts already sent cannot be recalled. The ${heldWith} keeps the minutes.${
            due && heldWith === "squad" ? " You cannot share them with this person again." : ""
          }`}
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

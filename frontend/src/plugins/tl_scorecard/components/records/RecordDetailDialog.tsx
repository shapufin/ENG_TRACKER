import React, { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Lock, Users } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import { tlScorecardService } from "../../services/tlScorecardService";
import type { IdleFlag, Meeting, MeetingReaders, MeetingShareRole } from "../../types/tlScorecard";
import { DETAIL_ITEMS, type DetailItem } from "./recordDetails";
import { errorMessage } from "./errorMessage";
import { StateBadge } from "./StateBadge";
import { canManage, type KindConfig, type RecordRow, type Viewer } from "./recordKinds";

interface RecordDetailDialogProps {
  open: boolean;
  config: KindConfig<RecordRow>;
  record: RecordRow;
  viewer: Viewer;
  onOpenChange: (open: boolean) => void;
  /** Starts the weekly status-update flow; rendered only for open idle flags the viewer manages. */
  onLogUpdate?: (record: RecordRow) => void;
}

const VisibilityChip: React.FC<{ item: DetailItem }> = ({ item }) => {
  if (item.visibility === "private") {
    return (
      <span className="bg-tone-warning-surface text-tone-warning-text inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold">
        <Lock className="h-3 w-3" aria-hidden="true" />
        Private — {item.sharedWith ?? "only you and staff"}
      </span>
    );
  }
  if (item.visibility === "shared") {
    return (
      <span className="bg-tone-info-surface text-tone-info-text inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold">
        <Users className="h-3 w-3" aria-hidden="true" />
        Shared with {item.sharedWith}
      </span>
    );
  }
  return null;
};

/**
 * A block carries prose, a custom node or a privacy label; anything else is a
 * one-line fact. Splitting the two stops a five-word value and a wall of notes
 * from carrying the same visual weight.
 */
const isBlock = (item: DetailItem): boolean =>
  Boolean(item.node || item.visibility || item.emptyText);

const DetailFact: React.FC<{ item: DetailItem }> = ({ item }) => (
  <div className="border-line-subtle rounded-lg border px-3.5 py-2.5">
    <h3 className="text-muted-foreground text-xs font-semibold">{item.label}</h3>
    <p className="mt-1 text-sm font-medium break-words">{item.text}</p>
  </div>
);

const DetailBlock: React.FC<{ item: DetailItem; headingId: string }> = ({ item, headingId }) => (
  <section
    aria-labelledby={headingId}
    className="border-line-subtle overflow-hidden rounded-lg border"
  >
    <div className="border-line-subtle bg-muted/40 flex flex-wrap items-center gap-2 border-b px-3.5 py-2">
      <h3 id={headingId} className="text-foreground text-xs font-semibold">
        {item.label}
      </h3>
      <VisibilityChip item={item} />
    </div>
    <div className="px-3.5 py-3">
      {item.node ??
        (item.text ? (
          <p className="text-sm leading-relaxed break-words whitespace-pre-wrap">{item.text}</p>
        ) : (
          <p className="text-muted-foreground text-sm italic">
            {item.emptyText ?? "None recorded."}
          </p>
        ))}
    </div>
  </section>
);

const SHARE_ROLES: { role: MeetingShareRole; label: string }[] = [
  { role: "project_manager", label: "Project Manager" },
  { role: "hbpr", label: "HBPR" },
];

/**
 * The organizer's controls for who besides the employee reads a 1-on-1. A share
 * is one click; stopping is confirmed, because copies already taken stay out.
 */
const OneOnOneSharing: React.FC<{ meeting: Meeting }> = ({ meeting }) => {
  const queryClient = useQueryClient();
  const idPrefix = useId();
  const [stopping, setStopping] = useState<{ role: MeetingShareRole; name: string } | null>(null);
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

  return (
    <section
      aria-labelledby={`${idPrefix}-title`}
      className="border-line-subtle overflow-hidden rounded-lg border"
    >
      <div className="border-line-subtle bg-muted/40 border-b px-3.5 py-2">
        <h3 id={`${idPrefix}-title`} className="text-foreground text-xs font-semibold">
          Who can read this 1-on-1
        </h3>
      </div>
      <div className="space-y-3 px-3.5 py-3">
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
          SHARE_ROLES.map(({ role, label }) => {
            const reader = readers.data[role];
            const statusId = `${idPrefix}-${role}`;
            const blocked = !meeting.shared_at
              ? "Give the minutes to the employee first."
              : !reader
                ? "Nobody can receive it in this role today."
                : null;
            const noteId =
              role === "project_manager" && !blocked && meeting.pm_note?.trim()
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
                    onClick={() => {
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
          description="This 1-on-1 leaves their lists and exports at once. Files already downloaded and alerts already sent cannot be recalled. The employee keeps the minutes."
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

/**
 * Full read view of one record: every serialized field, full notes (no
 * truncation) and the privacy label on each free-text block, plus the data the
 * table never shows — meeting attendees and the idle flag's weekly status log.
 */
export const RecordDetailDialog: React.FC<RecordDetailDialogProps> = ({
  open,
  config,
  record,
  viewer,
  onOpenChange,
  onLogUpdate,
}) => {
  const items = DETAIL_ITEMS[config.key](record, viewer);
  const facts = items.filter((item) => !isBlock(item));
  const blocks = items.filter(isBlock);
  const idPrefix = useId();
  const state = config.state(record);
  const canLogUpdate =
    config.key === "idle" &&
    (record as IdleFlag).status === "open" &&
    canManage(viewer, (record as IdleFlag).flagged_by) &&
    Boolean(onLogUpdate);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="neutral">{config.typeChip(record)}</Badge>
            <StateBadge {...state} />
          </div>
          <DialogTitle>{config.title(record)}</DialogTitle>
          <DialogDescription>
            {config.label} · {config.date(record)} · {config.person(record)}
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          {facts.length > 0 && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {facts.map((item) => (
                <DetailFact key={item.label} item={item} />
              ))}
            </div>
          )}
          {config.key === "meetings" &&
            (record as Meeting).meeting_type === "one_on_one" &&
            (record as Meeting).organizer === viewer.userId && (
              <OneOnOneSharing meeting={record as Meeting} />
            )}
          {blocks.length > 0 && (
            <div className="space-y-3">
              {blocks.map((item, index) => (
                <DetailBlock key={item.label} item={item} headingId={`${idPrefix}-${index}`} />
              ))}
            </div>
          )}
        </DialogBody>
        <DialogFooter>
          {canLogUpdate && (
            <Button type="button" onClick={() => onLogUpdate?.(record)}>
              Log weekly update
            </Button>
          )}
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

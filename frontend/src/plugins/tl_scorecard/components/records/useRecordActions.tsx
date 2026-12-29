import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { useMeetingReaders } from "../../hooks/useMeetingReaders";
import { tlScorecardService } from "../../services/tlScorecardService";
import { meetingPath } from "../meetings/meetingMeta";
import { EditRecordDialog } from "./EditRecordDialog";
import { errorMessage } from "./errorMessage";
import { LogIdleStatusUpdateDialog } from "./LogIdleStatusUpdateDialog";
import { meetingShareCopy } from "./meetingShareCopy";
import { NoteActionDialog } from "./NoteActionDialog";
import { RecordDetailDialog } from "./RecordDetailDialog";
import type { IdleFlag, Meeting } from "../../types/tlScorecard";
import type { KindConfig, RecordActionId, RecordKind, RecordRow, Viewer } from "./recordKinds";

interface NoteAction {
  title: string;
  fieldLabel: string;
  submitLabel: string;
  required: boolean;
  success: string;
  call: (id: number, note: string) => Promise<unknown>;
}

const NOTE_ACTIONS: Partial<Record<RecordActionId, NoteAction>> = {
  share: {
    title: "Share a summary",
    fieldLabel: "Summary for the team member",
    submitLabel: "Share summary",
    required: true,
    success: "Summary shared",
    call: (id, note) => tlScorecardService.shareMeeting(id, note),
  },
  reject: {
    title: "Return PIP to the Line Manager",
    fieldLabel: "Reason",
    submitLabel: "Return PIP",
    required: true,
    success: "PIP returned to the Line Manager",
    call: (id, note) => tlScorecardService.rejectPIPRecord(id, note),
  },
  cancel: {
    title: "Cancel PIP",
    fieldLabel: "Reason",
    submitLabel: "Cancel PIP",
    required: true,
    success: "PIP cancelled",
    call: (id, note) => tlScorecardService.cancelPIPRecord(id, note),
  },
  promote: {
    title: "Promote",
    fieldLabel: "Decision note (optional)",
    submitLabel: "Promote",
    required: false,
    success: "Marked as promoted",
    call: (id, decision_note) =>
      tlScorecardService.decidePromotionFlag(id, { status: "promoted", decision_note }),
  },
  decline: {
    title: "Decline promotion",
    fieldLabel: "Decision note (optional)",
    submitLabel: "Decline",
    required: false,
    success: "Nomination declined",
    call: (id, decision_note) =>
      tlScorecardService.decidePromotionFlag(id, { status: "declined", decision_note }),
  },
};

const ONE_CLICK: Partial<
  Record<RecordActionId, { success: string; call: (id: number) => Promise<unknown> }>
> = {
  resolve: { success: "Marked resolved", call: (id) => tlScorecardService.resolveIdleFlag(id) },
  address: { success: "Marked addressed", call: (id) => tlScorecardService.addressAbsence(id) },
  approve: { success: "PIP approved", call: (id) => tlScorecardService.approvePIPRecord(id) },
  complete: { success: "PIP completed", call: (id) => tlScorecardService.completePIPRecord(id) },
};

interface Pending {
  action: RecordActionId;
  config: KindConfig<RecordRow>;
  record: RecordRow;
}

const INVALIDATED = ["records", "scorecard", "escalations"] as const;
const MEETING_INVALIDATED = ["meeting-plans", "team-members", "meeting-readers"] as const;

/** Runs a record's state action and renders the dialogs that action needs. */
export const useRecordActions = (viewer: Viewer) => {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [pending, setPending] = useState<Pending | null>(null);
  const [detail, setDetail] = useState<Pick<Pending, "config" | "record"> | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const isOpen = pending !== null || detail !== null;
  const openerRef = useDialogFocus(isOpen);
  // A dialog that opens from another one keeps the first opener.
  const rememberOpener = () => {
    if (!isOpen) openerRef.current = document.activeElement as HTMLElement | null;
  };

  // Sharing a meeting summary needs the paired PM's name for the helper text. The endpoint
  // answers for the caller, so staff sharing someone else's meeting get the "if any" wording.
  const shareRecord = pending?.action === "share" ? (pending.record as Meeting) : null;
  const isOrganizer = shareRecord !== null && shareRecord.organizer === viewer.userId;
  // Squad minutes reach that person with the share, so the form confirms who it is.
  const isOwnSquad = isOrganizer && shareRecord.meeting_type === "team_meeting";
  const readers = useMeetingReaders(shareRecord?.id ?? 0, isOwnSquad);
  /** Null when nobody is paired, undefined while that is not known. */
  const squadReader = isOwnSquad ? readers.data && readers.data.project_manager : undefined;
  const pmQuery = useQuery({
    queryKey: ["tl-scorecard", "my-project-manager"],
    queryFn: () => tlScorecardService.getMyProjectManager(),
    // The screen itself says when this optional source is unavailable.
    meta: { silentError: true },
    enabled: isOrganizer && !isOwnSquad,
    retry: false,
    staleTime: 5 * 60 * 1000,
  });
  const shareCopy = shareRecord
    ? meetingShareCopy(
        shareRecord,
        isOwnSquad
          ? squadReader && squadReader.name
          : isOrganizer && pmQuery.data
            ? pmQuery.data.name?.trim() || null
            : undefined
      )
    : null;

  const perform = async (fn: () => Promise<unknown>, success: string, kind?: RecordKind) => {
    try {
      await fn();
    } catch (error) {
      toast.error(errorMessage(error));
      // Somebody else may be the Project Manager now; an open form then names them.
      if (kind === "meetings")
        void queryClient.invalidateQueries({ queryKey: ["tl-scorecard", "meeting-readers"] });
      throw error;
    }
    toast.success(success);
    const keys = kind === "meetings" ? [...INVALIDATED, ...MEETING_INVALIDATED] : INVALIDATED;
    await Promise.all(
      keys.map((key) => queryClient.invalidateQueries({ queryKey: ["tl-scorecard", key] }))
    );
  };

  const run = (action: RecordActionId, config: KindConfig<RecordRow>, record: RecordRow) => {
    const oneClick = ONE_CLICK[action];
    if (oneClick) {
      perform(() => oneClick.call(record.id), oneClick.success, config.key).catch(() => undefined);
      return;
    }
    rememberOpener();
    setPending({ action, config, record });
  };

  const close = () => setPending(null);
  const noteAction = pending ? NOTE_ACTIONS[pending.action] : undefined;
  const view = (config: KindConfig<RecordRow>, record: RecordRow) => {
    const meeting = config.key === "meetings" ? (record as Meeting) : null;
    // Its page opens for the Line Manager who held it; staff read what was shared, here.
    if (meeting?.template_version && meeting.organizer === viewer.userId) {
      void navigate(meetingPath(meeting.id));
    } else {
      rememberOpener();
      setDetail({ config, record });
    }
  };

  const dialogs = (
    <>
      {detail && (
        <RecordDetailDialog
          open
          config={detail.config}
          record={detail.record}
          viewer={viewer}
          onOpenChange={(open) => {
            if (!open) setDetail(null);
          }}
          onLogUpdate={(record) => {
            setDetail(null);
            setPending({ action: "log-update", config: detail.config, record });
          }}
        />
      )}
      {pending?.action === "log-update" && (
        <LogIdleStatusUpdateDialog
          key={pending.record.id}
          open
          flag={pending.record as IdleFlag}
          onOpenChange={(open) => {
            if (!open) close();
          }}
          onSubmit={(data) =>
            perform(
              () =>
                tlScorecardService.createIdleStatusUpdate({
                  flag: pending.record.id,
                  ...data,
                }),
              "Weekly update logged"
            )
          }
        />
      )}
      {pending?.action === "edit" && (
        <EditRecordDialog
          key={pending.record.id}
          kind={pending.config.key}
          record={pending.record}
          onClose={close}
          onSubmit={(data) =>
            perform(
              () =>
                tlScorecardService.updateRecord(pending.config.resource, pending.record.id, data),
              "Changes saved",
              pending.config.key
            )
          }
        />
      )}
      {pending?.action === "delete" && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && close()}
          title={`Delete ${pending.config.title(pending.record)}?`}
          description={`This ${pending.config.noun} will be removed from your records. This cannot be undone.`}
          variant="destructive"
          confirmLabel="Delete"
          isConfirming={isDeleting}
          onConfirm={async () => {
            setIsDeleting(true);
            try {
              await perform(
                () => tlScorecardService.deleteRecord(pending.config.resource, pending.record.id),
                `${pending.config.noun[0].toUpperCase()}${pending.config.noun.slice(1)} deleted`,
                pending.config.key
              );
              close();
            } catch {
              // Already reported; leave the dialog open so the user can retry or cancel.
            } finally {
              setIsDeleting(false);
            }
          }}
        />
      )}
      {pending && noteAction && (
        <NoteActionDialog
          key={`${pending.action}-${pending.record.id}`}
          open
          onOpenChange={(open) => !open && close()}
          title={noteAction.title}
          description={pending.config.title(pending.record)}
          fieldLabel={shareCopy?.fieldLabel ?? noteAction.fieldLabel}
          helper={shareCopy?.helper}
          submitLabel={noteAction.submitLabel}
          required={noteAction.required}
          onSubmit={(note) =>
            perform(
              () =>
                isOwnSquad
                  ? tlScorecardService.shareMeeting(
                      pending.record.id,
                      note,
                      squadReader && squadReader.id
                    )
                  : noteAction.call(pending.record.id, note),
              noteAction.success,
              pending.config.key
            )
          }
        />
      )}
    </>
  );

  return { run, view, dialogs };
};

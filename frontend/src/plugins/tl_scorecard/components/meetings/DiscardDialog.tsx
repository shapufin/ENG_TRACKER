import React from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { meetingsService } from "../../services/meetingsService";
import { errorMessage } from "../records/errorMessage";

interface DiscardDialogProps {
  meetingId: number;
  onOpenChange: (open: boolean) => void;
  onDiscarded: () => void;
}

const Items: React.FC<{ title: string; items: string[] }> = ({ title, items }) =>
  items.length === 0 ? null : (
    <div>
      <h3 className="text-sm font-medium">{title}</h3>
      <ul className="text-muted-foreground mt-1 list-disc space-y-1 pl-5 text-sm break-words">
        {items.map((text, index) => (
          <li key={index}>{text}</li>
        ))}
      </ul>
    </div>
  );

/** Says exactly what goes with the meeting before it goes. Mount it only while open. */
export const DiscardDialog: React.FC<DiscardDialogProps> = ({
  meetingId,
  onOpenChange,
  onDiscarded,
}) => {
  const preview = useQuery({
    queryKey: ["tl-scorecard", "discard-preview", meetingId],
    queryFn: () => meetingsService.discardPreview(meetingId),
    gcTime: 0,
    meta: { silentError: true },
  });
  const discard = useMutation({
    mutationFn: () => meetingsService.discard(meetingId),
    onSuccess: onDiscarded,
    meta: { silentError: true },
  });
  const failure = discard.error ?? preview.error;
  return (
    <ConfirmDialog
      open
      onOpenChange={onOpenChange}
      title="Discard this meeting?"
      description="The meeting, its text and your private notes are deleted. It no longer counts as held. This cannot be undone."
      confirmLabel="Discard meeting"
      variant="destructive"
      isConfirming={discard.isPending}
      confirmDisabled={!preview.data || preview.data.reason !== null}
      onConfirm={() => discard.mutate()}
    >
      <div className="space-y-3">
        {preview.isPending && (
          <p aria-busy="true" className="text-muted-foreground text-sm">
            Checking its action items…
          </p>
        )}
        {preview.data?.reason && (
          <p role="alert" className="text-tone-danger-text text-sm">
            {preview.data.reason}
          </p>
        )}
        {preview.data && preview.data.reason === null && (
          <>
            <Items title="These actions are deleted too" items={preview.data.deleted} />
            <Items title="These stay, a shared meeting lists them" items={preview.data.kept} />
            <Items title="These are open again" items={preview.data.reopened} />
          </>
        )}
        {failure && (
          <p role="alert" className="text-tone-danger-text text-sm">
            {errorMessage(failure)}
          </p>
        )}
      </div>
    </ConfirmDialog>
  );
};

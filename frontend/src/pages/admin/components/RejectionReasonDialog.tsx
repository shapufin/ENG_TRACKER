import React, { useState } from "react";
import {
  DialogBody,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

interface RejectionReasonDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (reason: string) => void;
  /** Blocks a second confirm while the caller's request is running. */
  isPending?: boolean;
}

export const RejectionReasonDialog: React.FC<RejectionReasonDialogProps> = ({
  open,
  onOpenChange,
  onConfirm,
  isPending = false,
}) => {
  const [reason, setReason] = useState("");
  // Cleared however the dialog closes, including a caller closing it itself.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (!open) setReason("");
  }

  const handleConfirm = () => {
    if (reason.trim()) {
      onConfirm(reason.trim());
    }
  };

  const handleClose = () => {
    setReason("");
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent size="sm">
        <DialogHeader className="shrink-0">
          <DialogTitle>Reject Entry</DialogTitle>
          <DialogDescription>Please provide a reason for rejection</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <div className="space-y-2">
            <Label
              htmlFor="rejection-reason"
              className="after:text-tone-danger-text after:ml-0.5 after:content-['*']"
            >
              Rejection reason
            </Label>
            <Textarea
              id="rejection-reason"
              placeholder="Enter rejection reason..."
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={4}
              required
            />
          </div>
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={handleClose}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            onClick={handleConfirm}
            disabled={!reason.trim() || isPending}
          >
            Confirm Rejection
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

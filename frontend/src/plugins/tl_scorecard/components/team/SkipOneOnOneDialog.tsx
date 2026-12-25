import React, { useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { FieldLabel } from "@/components/ui/FieldLabel";
import { FormDialog } from "@/components/ui/FormDialog";
import { Textarea } from "@/components/ui/textarea";
import { formatDateDDMMYYYY } from "@/lib/date-format-utils";

interface SkipOneOnOneDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employeeName: string;
  dueOn: string;
  /** True when the slot is overdue: offers to skip every overdue slot with the one reason. */
  overdue?: boolean;
  onSkip: (reason: string, allDue: boolean) => Promise<void>;
  /** Wording overrides so a planned squad or Manager meeting reuses this dialog. */
  title?: string;
  description?: string;
  submitLabel?: string;
  reasonPlaceholder?: string;
  allDueLabel?: string;
}

/** A skipped meeting needs a reason. It is not a held meeting and does not count as one. */
export const SkipOneOnOneDialog: React.FC<SkipOneOnOneDialogProps> = ({
  open,
  onOpenChange,
  employeeName,
  dueOn,
  overdue = false,
  onSkip,
  title = "Skip this 1-on-1",
  description,
  submitLabel = "Skip 1-on-1",
  reasonPlaceholder = "Why this 1-on-1 will not happen...",
  allDueLabel = "Skip all overdue 1-on-1s",
}) => {
  const [reason, setReason] = useState("");
  const [allDue, setAllDue] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) return;
    setIsSubmitting(true);
    try {
      await onSkip(reason.trim(), overdue && allDue);
      onOpenChange(false);
    } catch {
      // The caller reports the failure; keep the dialog open for a retry.
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      size="md"
      title={title}
      description={
        description ??
        `${employeeName}, due ${formatDateDDMMYYYY(dueOn)}. A skipped 1-on-1 moves the schedule on but does not count as held.`
      }
      onSubmit={handleSubmit}
      isSubmitting={isSubmitting}
      submitLabel={submitLabel}
      submitDisabled={!reason.trim()}
    >
      <div className="space-y-2">
        <FieldLabel htmlFor="oo-skip-reason" required>
          Reason
        </FieldLabel>
        <Textarea
          id="oo-skip-reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={reasonPlaceholder}
          rows={3}
        />
        {overdue && (
          <label className="flex min-h-8 items-center gap-2 text-sm">
            <Checkbox
              checked={allDue}
              onCheckedChange={(v) => setAllDue(v === true)}
              aria-label={allDueLabel}
            />
            {allDueLabel}
          </label>
        )}
      </div>
    </FormDialog>
  );
};

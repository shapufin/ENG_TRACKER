import { currentBusinessDateISO, currentBusinessYear } from "@/lib/date-format-utils";
import React, { useState } from "react";
import { FieldLabel } from "@/components/ui/FieldLabel";
import { FormDialog } from "@/components/ui/FormDialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { HbprEvidence, HbprEvidenceKind, HbprEvidencePayload } from "../../types/tlScorecard";
import { EVIDENCE_KIND_LABELS } from "../hbpr/hbprMeta";

const KINDS: HbprEvidenceKind[] = ["epr_mid_year", "epr_year_end"];

interface HbprEvidenceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The assignment the evidence belongs to (the Line Manager's open partnership). */
  assignmentId: number;
  onSave: (data: HbprEvidencePayload) => Promise<void>;
  /** The entry being edited; leave it out to log a new one. */
  initial?: HbprEvidence;
  defaultYear?: number;
}

/**
 * Logs or edits the HBPR's mid-year or year-end EPR participation. Squad meetings are not logged
 * here: they are held on their own page. Only the assigned Line Manager (and staff) may author.
 */
export const HbprEvidenceDialog: React.FC<HbprEvidenceDialogProps> = ({
  open,
  onOpenChange,
  assignmentId,
  onSave,
  initial,
  defaultYear,
}) => {
  const isEdit = initial !== undefined;
  const [kind, setKind] = useState<HbprEvidenceKind>(initial?.kind ?? "epr_mid_year");
  const [occurredOn, setOccurredOn] = useState(initial?.occurred_on ?? currentBusinessDateISO());
  const [year, setYear] = useState(
    String(initial?.reporting_year ?? defaultYear ?? currentBusinessYear())
  );
  const [summary, setSummary] = useState(initial?.shared_summary ?? "");
  const [actionItems, setActionItems] = useState(initial?.action_items ?? "");
  const [referenceUrl, setReferenceUrl] = useState(initial?.reference_url ?? "");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const yearValue = Number(year);
  const yearValid = Number.isInteger(yearValue) && yearValue >= 2000 && yearValue <= 2100;
  const canSubmit = Boolean(occurredOn) && yearValid;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setIsSubmitting(true);
    try {
      await onSave({
        assignment: assignmentId,
        kind,
        status: "held",
        cancel_reason: "",
        occurred_on: occurredOn,
        reporting_year: yearValue,
        shared_summary: summary.trim(),
        action_items: actionItems.trim(),
        reference_url: referenceUrl.trim(),
      });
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
      title={isEdit ? "Edit EPR participation" : "Log EPR participation"}
      description="Logged by the assigned Line Manager. Your HBPR and staff can read it."
      onSubmit={handleSubmit}
      isSubmitting={isSubmitting}
      submitLabel={isEdit ? "Save changes" : "Save entry"}
      submitDisabled={!canSubmit}
    >
      <div className="space-y-4">
        <div className="space-y-2">
          <FieldLabel htmlFor="hbpr-evidence-kind" required>
            Entry type
          </FieldLabel>
          <Select value={kind} onValueChange={(v) => setKind(v as HbprEvidenceKind)}>
            <SelectTrigger id="hbpr-evidence-kind">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {KINDS.map((k) => (
                <SelectItem key={k} value={k}>
                  {EVIDENCE_KIND_LABELS[k]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <FieldLabel htmlFor="hbpr-evidence-date" required>
              Participation date
            </FieldLabel>
            <Input
              id="hbpr-evidence-date"
              type="date"
              value={occurredOn}
              onChange={(e) => setOccurredOn(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <FieldLabel htmlFor="hbpr-evidence-year" required>
              Reporting year
            </FieldLabel>
            <Input
              id="hbpr-evidence-year"
              type="number"
              min={2000}
              max={2100}
              value={year}
              onChange={(e) => setYear(e.target.value)}
            />
            {!yearValid && (
              <p role="alert" className="text-tone-danger-text mt-1 text-xs">
                Enter a year between 2000 and 2100.
              </p>
            )}
          </div>
        </div>

        <div className="space-y-2">
          <FieldLabel htmlFor="hbpr-evidence-summary">Summary</FieldLabel>
          <Textarea
            id="hbpr-evidence-summary"
            rows={4}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="What was discussed and agreed."
          />
        </div>

        <div className="space-y-2">
          <FieldLabel htmlFor="hbpr-evidence-actions">Action items</FieldLabel>
          <Textarea
            id="hbpr-evidence-actions"
            rows={3}
            value={actionItems}
            onChange={(e) => setActionItems(e.target.value)}
            placeholder="Follow-ups with an owner."
          />
        </div>

        <div className="space-y-2">
          <FieldLabel htmlFor="hbpr-evidence-reference">Reference link</FieldLabel>
          <Input
            id="hbpr-evidence-reference"
            type="url"
            value={referenceUrl}
            onChange={(e) => setReferenceUrl(e.target.value)}
            placeholder="https://…"
          />
        </div>
      </div>
    </FormDialog>
  );
};

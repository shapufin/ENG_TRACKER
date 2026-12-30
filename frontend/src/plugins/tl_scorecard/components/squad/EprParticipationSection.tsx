import { surface } from "@/components/ui/surface";
import { cn } from "@/lib/utils";
import React, { useState } from "react";
import { ExternalLink, Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { evidenceForYear } from "../../hooks/useHbprWorkspaceQueries";
import type { HbprEvidence, HbprEvidencePayload } from "../../types/tlScorecard";
import { EVIDENCE_KIND_LABELS, formatDate } from "../hbpr/hbprMeta";
import { AttendedEmployees } from "../partnership/AttendedEmployees";
import { GroupedEvidenceList } from "../partnership/GroupedEvidenceList";
import { HbprEvidenceDialog } from "../scorecard/HbprEvidenceDialog";
import { SectionBand } from "../scorecard/primitives";

interface EprParticipationSectionProps {
  assignmentId: number;
  year: number;
  evidence: HbprEvidence[];
  canAuthor: boolean;
  onCreate: (data: HbprEvidencePayload) => Promise<void>;
  onUpdate: (id: number, data: HbprEvidencePayload) => Promise<void>;
}

/** The HBPR's mid-year and year-end EPR participation for one reporting year. */
export const EprParticipationSection: React.FC<EprParticipationSectionProps> = ({
  assignmentId,
  year,
  evidence,
  canAuthor,
  onCreate,
  onUpdate,
}) => {
  const [dialog, setDialog] = useState<{ row: HbprEvidence | null } | null>(null);
  const rows = evidenceForYear(evidence, year).filter(
    (row) => row.assignment === assignmentId && row.kind !== "cadence_meeting"
  );

  return (
    <section aria-label="EPR participation">
      <SectionBand
        divider
        title="EPR participation"
        description={`${rows.length} ${rows.length === 1 ? "entry" : "entries"} logged for ${year}`}
        actions={
          canAuthor ? (
            <Button
              type="button"
              variant="outline"
              size="control-sm"
              onClick={() => setDialog({ row: null })}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Log EPR participation
            </Button>
          ) : undefined
        }
      >
        <GroupedEvidenceList
          rows={rows}
          kinds={["epr_mid_year", "epr_year_end"]}
          listClassName={cn(
            surface.card,
            surface.cardRaised,
            "divide-line-subtle divide-y overflow-hidden"
          )}
          renderRow={(row) => (
            <div className="grid gap-2 px-4 py-3 sm:grid-cols-[118px_minmax(0,1fr)_auto] sm:items-start sm:gap-4">
              <span className="text-sm font-medium tabular-nums">
                {formatDate(row.occurred_on)}
              </span>
              <div className="min-w-0">
                {row.shared_summary && (
                  <p className="text-sm break-words whitespace-pre-line">{row.shared_summary}</p>
                )}
                <AttendedEmployees employees={row.attended_employees} />
                {row.action_items && (
                  <p className="text-muted-foreground mt-2 text-xs break-words whitespace-pre-line">
                    Action items: {row.action_items}
                  </p>
                )}
                {row.reference_url && (
                  <a
                    href={row.reference_url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="text-primary mt-2 inline-flex min-h-6 items-center gap-1.5 text-xs font-medium underline-offset-4 hover:underline"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    Reference
                  </a>
                )}
              </div>
              {canAuthor && (
                <Button
                  type="button"
                  variant="outline"
                  size="control-xs"
                  className="justify-self-start sm:justify-self-end"
                  onClick={() => setDialog({ row })}
                  aria-label={`Edit ${EVIDENCE_KIND_LABELS[row.kind]} on ${formatDate(row.occurred_on)}`}
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  Edit
                </Button>
              )}
            </div>
          )}
        />
      </SectionBand>
      {canAuthor && dialog && (
        <HbprEvidenceDialog
          key={dialog.row?.id ?? "create"}
          open
          onOpenChange={(open) => !open && setDialog(null)}
          assignmentId={assignmentId}
          defaultYear={year}
          initial={dialog.row ?? undefined}
          onSave={(data) => (dialog.row ? onUpdate(dialog.row.id, data) : onCreate(data))}
        />
      )}
    </section>
  );
};

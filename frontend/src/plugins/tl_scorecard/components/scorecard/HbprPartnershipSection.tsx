import React, { useState } from "react";
import { AttendedEmployees } from "../partnership/AttendedEmployees";
import {
  CalendarClock,
  ExternalLink,
  FileText,
  Handshake,
  History,
  Pencil,
  Plus,
} from "lucide-react";
import { UserAvatar } from "@/components/calendar/UserAvatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { GlassCard } from "@/components/ui/GlassCard";
import { InfoCallout } from "@/components/ui/InfoCallout";
import type {
  HbprEvidence,
  HbprCadencePayload,
  HbprEvidencePayload,
  HbprPartnership,
  YearEndEvidencePack,
} from "../../types/tlScorecard";
import {
  CADENCE_STATUS_LABELS,
  CADENCE_STATUS_TONE,
  EVIDENCE_KIND_LABELS,
  cadenceLabel,
  formatDate,
  nextMeetingSlot,
} from "../hbpr/hbprMeta";
import { GroupedEvidenceList } from "../partnership/GroupedEvidenceList";
import { EvidencePackDialog } from "./EvidencePackDialog";
import { HbprCadenceDialog } from "./HbprCadenceDialog";
import { HbprCadenceMissingBanner } from "./HbprCadenceMissingBanner";
import { HbprEvidenceDialog } from "./HbprEvidenceDialog";

interface HbprPartnershipSectionProps {
  partnership: HbprPartnership | undefined;
  /** Evidence rows for this leader (already scoped by the caller). */
  evidence: HbprEvidence[];
  evidenceLoading?: boolean;
  evidenceError?: boolean;
  onRetryEvidence?: () => void;
  year: number;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  /** Only the assigned Line Manager may author the evidence. */
  canAuthor: boolean;
  onCreate: (data: HbprEvidencePayload) => Promise<void>;
  onUpdate: (id: number, data: HbprEvidencePayload) => Promise<void>;
  /** Changes the meeting schedule; offered only when the server says `can_edit_cadence`. */
  onUpdateCadence: (data: HbprCadencePayload) => Promise<void>;
  /** Fetches the packaged year-end evidence summary for an assignment+year. */
  loadEvidencePack: (assignmentId: number, year: number) => Promise<YearEndEvidencePack>;
}

/**
 * The Line Manager's HBPR partnership: who their HBPR is, the cadence state, and
 * the governance evidence they author. Read-only for anyone but the Line Manager.
 */
export const HbprPartnershipSection: React.FC<HbprPartnershipSectionProps> = ({
  partnership,
  evidence,
  evidenceLoading,
  evidenceError,
  onRetryEvidence,
  year,
  isLoading,
  isError,
  onRetry,
  canAuthor,
  onCreate,
  onUpdate,
  onUpdateCadence,
  loadEvidencePack,
}) => {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<HbprEvidence | null>(null);
  const [packAssignmentId, setPackAssignmentId] = useState<number | null>(null);
  const [cadenceOpen, setCadenceOpen] = useState(false);
  const [intent, setIntent] = useState<"held" | "cancelled">("held");

  const assignment = partnership?.assignment ?? null;
  const groups = new Map<number, HbprEvidence[]>();
  const sortedEvidence = [...evidence].sort(
    (a, b) =>
      (b.assignment_effective_from ?? b.occurred_on).localeCompare(
        a.assignment_effective_from ?? a.occurred_on
      ) || b.occurred_on.localeCompare(a.occurred_on)
  );
  for (const row of sortedEvidence) {
    const group = groups.get(row.assignment);
    if (group) group.push(row);
    else groups.set(row.assignment, [row]);
  }

  const openCreate = (next: "held" | "cancelled" = "held") => {
    setEditing(null);
    setIntent(next);
    setDialogOpen(true);
  };
  // The slot that was due, capped at today: evidence cannot be dated in the future.
  const today = new Date().toISOString().slice(0, 10);
  const dueDate = assignment?.next_due_on ?? null;
  const suggestedDate = dueDate && dueDate < today ? dueDate : today;
  const dueReached = Boolean(dueDate && dueDate <= today);
  const slot = assignment
    ? nextMeetingSlot(assignment.next_due_on, assignment.cadence_status)
    : null;
  const openEdit = (row: HbprEvidence) => {
    setEditing(row);
    setDialogOpen(true);
  };
  // Mount the dialog only while open (keyed), so its fields re-seed from
  // `initial` instead of holding the values of a previously edited row.
  const closeDialog = () => {
    setDialogOpen(false);
    setEditing(null);
  };

  return (
    <section aria-labelledby="hbpr-partnership" className="space-y-3">
      <h2 id="hbpr-partnership" className="text-base font-semibold">
        HBPR partnership
      </h2>

      {isError ? (
        <ErrorCard title="Could not load your HBPR partnership" onRetry={onRetry} />
      ) : isLoading ? (
        <div aria-busy="true" className="space-y-2">
          <span className="sr-only">Loading your HBPR partnership…</span>
          <div className="bg-muted/40 h-24 animate-pulse rounded-xl border" />
          <div className="bg-muted/40 h-20 animate-pulse rounded-xl border" />
        </div>
      ) : !assignment ? (
        <GlassCard animateOnMount={false} className="p-0">
          <EmptyState
            icon={Handshake}
            title="No active HR business partner assignment"
            description="An administrator can pair you with an HR business partner. Past entries appear here in their reporting year."
            className="py-10"
          />
        </GlassCard>
      ) : (
        <>
          <HbprCadenceMissingBanner assignment={assignment} onSetUp={() => setCadenceOpen(true)} />
          <GlassCard animateOnMount={false} className="p-0">
            <div className="border-border bg-muted/40 flex flex-wrap items-center justify-between gap-3 border-b p-4">
              <div className="flex min-w-0 items-center gap-3">
                <UserAvatar
                  name={assignment.hbpr.name}
                  colorSeed={assignment.hbpr.id}
                  size="md"
                  className="shrink-0"
                />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold break-words">{assignment.hbpr.name}</h3>
                    <Badge variant={CADENCE_STATUS_TONE[assignment.cadence_status]}>
                      {CADENCE_STATUS_LABELS[assignment.cadence_status]}
                    </Badge>
                  </div>
                  <p className="text-muted-foreground mt-1 text-xs">
                    HR business partner ·{" "}
                    {cadenceLabel(assignment.cadence, assignment.cadence_display)} · paired since{" "}
                    {formatDate(assignment.effective_from)}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPackAssignmentId(assignment.id)}
                >
                  <FileText className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                  {year} summary
                </Button>
                {assignment.can_edit_cadence && (
                  <Button variant="outline" size="sm" onClick={() => setCadenceOpen(true)}>
                    <CalendarClock className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                    {assignment.cadence ? "Change schedule" : "Set schedule"}
                  </Button>
                )}
                {canAuthor && (
                  <Button size="sm" onClick={() => openCreate("held")}>
                    <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                    Log cadence meeting
                  </Button>
                )}
              </div>
            </div>

            <div className="p-4">
              <dl className="[&>div]:bg-muted/40 [&>div]:border-border grid gap-3 text-xs md:grid-cols-3 [&>div]:rounded-lg [&>div]:border [&>div]:p-3">
                <div>
                  <dt className="text-muted-foreground">Last meeting held</dt>
                  <dd className="mt-0.5 font-medium tabular-nums">
                    {assignment.last_meeting_on
                      ? formatDate(assignment.last_meeting_on)
                      : "None yet"}
                  </dd>
                  <dd className="text-muted-foreground mt-1 tabular-nums">
                    {assignment.evidence_count} entries logged
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">{slot?.label ?? "Next meeting"}</dt>
                  <dd className="mt-0.5 flex items-center gap-1.5 font-medium tabular-nums">
                    <CalendarClock
                      className="text-muted-foreground h-3.5 w-3.5 shrink-0"
                      aria-hidden="true"
                    />
                    {formatDate(assignment.next_due_on)}
                  </dd>
                  {slot && (
                    <dd className="mt-1">
                      <Badge variant={slot.tone}>{slot.chip}</Badge>
                    </dd>
                  )}
                  {assignment.next_due_moved_from && (
                    <dd className="text-muted-foreground mt-1">
                      Moved from {formatDate(assignment.next_due_moved_from)} (public holiday)
                    </dd>
                  )}
                </div>
                <div>
                  <dt className="text-muted-foreground">EPR participation</dt>
                  <dd className="mt-2 flex flex-wrap gap-2">
                    <Badge variant={assignment.epr_mid_year ? "success" : "warning"}>
                      Mid-year EPR: {assignment.epr_mid_year ? "logged" : "not logged"}
                    </Badge>
                    <Badge variant={assignment.epr_year_end ? "success" : "warning"}>
                      Year-end EPR: {assignment.epr_year_end ? "logged" : "not logged"}
                    </Badge>
                  </dd>
                </div>
              </dl>

              {canAuthor && assignment.next_due_on && (
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <Button size="sm" onClick={() => openCreate("held")}>
                    Meeting held
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={!dueReached}
                    title={dueReached ? undefined : "Available once the meeting date has arrived"}
                    onClick={() => openCreate("cancelled")}
                  >
                    Cancel meeting
                  </Button>
                  <span className="text-muted-foreground text-xs">
                    Due {formatDate(assignment.next_due_on)}. Cancelling needs a reason and moves to
                    the next slot.
                  </span>
                </div>
              )}
            </div>
          </GlassCard>

          {canAuthor && dialogOpen && (
            <HbprEvidenceDialog
              key={editing?.id ?? "create"}
              open
              onOpenChange={(open) => !open && closeDialog()}
              assignmentId={assignment.id}
              defaultYear={year}
              mode={editing ? "edit" : "create"}
              initial={editing ?? undefined}
              intent={intent}
              suggestedDate={suggestedDate}
              onSave={(data) => (editing ? onUpdate(editing.id, data) : onCreate(data))}
            />
          )}

          {assignment.can_edit_cadence && cadenceOpen && (
            <HbprCadenceDialog
              open
              onOpenChange={setCadenceOpen}
              assignment={assignment}
              onSave={onUpdateCadence}
            />
          )}
        </>
      )}

      {evidenceError && (
        <ErrorCard title="Could not load the partnership log" onRetry={onRetryEvidence} />
      )}
      {evidenceLoading ? (
        <p role="status" className="text-muted-foreground text-sm">
          Loading the partnership log…
        </p>
      ) : null}
      {!evidenceLoading && !evidenceError && evidence.length === 0 && assignment && (
        <InfoCallout
          tone="info"
          icon={<History className="h-4 w-4" aria-hidden="true" />}
          label={`Nothing logged for ${year}`}
        >
          {/* Prose goes in children (sans): `value` renders mono/tabular for short emphasised values. */}
          {canAuthor ? (
            <span className="text-muted-foreground min-w-0">
              Record your cadence meetings and EPR participation to start the log.
            </span>
          ) : undefined}
        </InfoCallout>
      )}
      {groups.size > 0 && <h2 className="pt-2 text-base font-semibold">Cadence timeline</h2>}
      {[...groups].map(([id, rows]) => {
        const first = rows[0];
        const isActiveAssignment = id === assignment?.id;
        const partnerName = first.hbpr_name ?? (isActiveAssignment ? assignment.hbpr.name : null);
        return (
          <section key={id} aria-labelledby={`partnership-log-${id}`} className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 id={`partnership-log-${id}`} className="text-sm font-semibold">
                  {partnerName ?? `Assignment ${id}`}
                </h3>
                {first.assignment_effective_from && (
                  <p className="text-muted-foreground text-xs tabular-nums">
                    {formatDate(first.assignment_effective_from)} to{" "}
                    {first.assignment_effective_to
                      ? formatDate(first.assignment_effective_to)
                      : "Present"}
                  </p>
                )}
              </div>
              {!isActiveAssignment && (
                <Button variant="outline" size="sm" onClick={() => setPackAssignmentId(id)}>
                  {year} summary
                </Button>
              )}
            </div>
            <GroupedEvidenceList
              rows={rows}
              chronological
              renderRow={(row) => (
                <GlassCard animateOnMount={false} className="p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium">
                          {EVIDENCE_KIND_LABELS[row.kind]}
                        </span>
                        <time
                          dateTime={row.occurred_on}
                          className="text-muted-foreground text-xs tabular-nums"
                        >
                          {formatDate(row.occurred_on)}
                        </time>
                        {row.status === "cancelled" && <Badge variant="warning">Cancelled</Badge>}
                      </div>
                      {row.reporting_year && (
                        <p className="text-muted-foreground mt-1 text-xs">
                          Reporting {row.reporting_year}
                        </p>
                      )}
                    </div>
                    {canAuthor && isActiveAssignment && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => openEdit(row)}
                        aria-label={`Edit ${EVIDENCE_KIND_LABELS[row.kind]} on ${formatDate(row.occurred_on)}`}
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        Edit
                      </Button>
                    )}
                  </div>

                  {row.status === "cancelled" && row.cancel_reason && (
                    <p className="mt-3 text-sm break-words whitespace-pre-line">
                      <span className="text-muted-foreground">Reason: </span>
                      {row.cancel_reason}
                    </p>
                  )}
                  {row.shared_summary && (
                    <p className="mt-3 text-sm break-words whitespace-pre-line">
                      {row.shared_summary}
                    </p>
                  )}
                  <AttendedEmployees employees={row.attended_employees} />
                  {row.action_items && (
                    <div className="border-line-subtle bg-muted/40 mt-3 rounded-lg border p-3">
                      <p className="text-muted-foreground text-xs font-medium">Action items</p>
                      <p className="mt-1 text-sm break-words whitespace-pre-line">
                        {row.action_items}
                      </p>
                    </div>
                  )}
                  {row.reference_url && (
                    <a
                      href={row.reference_url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="text-primary mt-3 inline-flex min-h-6 items-center gap-1.5 text-xs font-medium underline-offset-4 hover:underline"
                    >
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      Reference
                    </a>
                  )}
                </GlassCard>
              )}
            />
          </section>
        );
      })}

      {packAssignmentId !== null && (
        <EvidencePackDialog
          key={`${packAssignmentId}-${year}`}
          open
          onOpenChange={(open) => !open && setPackAssignmentId(null)}
          load={() => loadEvidencePack(packAssignmentId, year)}
        />
      )}
    </section>
  );
};

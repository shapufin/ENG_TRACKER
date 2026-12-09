import React, { useMemo, useState } from "react";
import {
  CalendarClock,
  CheckCircle2,
  Clock3,
  ExternalLink,
  FileText,
  Handshake,
  History,
  Pencil,
  Plus,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { GlassCard } from "@/components/ui/GlassCard";
import { InfoCallout } from "@/components/ui/InfoCallout";
import { SearchField } from "@/components/ui/SearchField";
import { toneSurfaceClass, toneTextClass } from "@/components/ui/tone";
import { cn } from "@/lib/utils";
import type {
  HbprCadencePayload,
  HbprEvidence,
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
import { AttendedEmployees } from "../partnership/AttendedEmployees";
import { GroupedEvidenceList } from "../partnership/GroupedEvidenceList";
import { EvidencePackDialog } from "./EvidencePackDialog";
import { HbprCadenceDialog } from "./HbprCadenceDialog";
import { HbprCadenceMissingBanner } from "./HbprCadenceMissingBanner";
import { HbprEvidenceDialog } from "./HbprEvidenceDialog";
import {
  ProgressRing,
  SCORECARD_CARD_CLASS,
  SCORECARD_TINTED_HEADER_CLASS,
  SCORECARD_WELL_CLASS,
  SectionBand,
} from "./primitives";

interface HbprPartnershipSectionProps {
  partnership: HbprPartnership | undefined;
  /** Evidence rows for this leader (already scoped by the caller). */
  evidence: HbprEvidence[];
  year: number;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  /** Only the assigned Line Manager (and staff) may author the evidence. */
  canAuthor: boolean;
  onCreate: (data: HbprEvidencePayload) => Promise<void>;
  onUpdate: (id: number, data: HbprEvidencePayload) => Promise<void>;
  /** Changes the meeting schedule; offered only when the server says `can_edit_cadence`. */
  onUpdateCadence: (data: HbprCadencePayload) => Promise<void>;
  /** Fetches the packaged year-end evidence summary for an assignment+year. */
  loadEvidencePack: (assignmentId: number, year: number) => Promise<YearEndEvidencePack>;
}

const initialsFor = (name: string): string => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "HB";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

const expectedAnnualFromCadence = (cadence: string | null | undefined): number | null => {
  if (cadence === "weekly") return 52;
  if (cadence === "biweekly") return 26;
  if (cadence === "monthly") return 12;
  return null;
};

/**
 * The Line Manager's HBPR partnership: who their HBPR is, the cadence state, and
 * the governance evidence they author. Read-only for anyone but the Line Manager.
 */
export const HbprPartnershipSection: React.FC<HbprPartnershipSectionProps> = ({
  partnership,
  evidence,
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
  const [packOpen, setPackOpen] = useState(false);
  const [cadenceOpen, setCadenceOpen] = useState(false);
  const [intent, setIntent] = useState<"held" | "cancelled">("held");
  const [historySearch, setHistorySearch] = useState("");

  const assignment = partnership?.assignment ?? null;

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

  const closeDialog = () => {
    setDialogOpen(false);
    setEditing(null);
  };

  const heldSessionsCount = useMemo(
    () =>
      evidence.filter((row) => row.kind === "cadence_meeting" && row.status !== "cancelled").length,
    [evidence]
  );
  const expectedAnnual = expectedAnnualFromCadence(assignment?.cadence);
  const cadenceCompletionPct =
    expectedAnnual != null
      ? Math.min(100, Math.round((heldSessionsCount / expectedAnnual) * 100))
      : 0;

  const filteredEvidence = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return evidence;
    return evidence.filter((row) =>
      [
        EVIDENCE_KIND_LABELS[row.kind],
        row.occurred_on,
        formatDate(row.occurred_on),
        row.shared_summary,
        row.action_items,
        row.cancel_reason,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(q)
    );
  }, [evidence, historySearch]);

  return (
    <section aria-labelledby="hbpr-partnership" className="space-y-6">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2
              id="hbpr-partnership"
              className="text-foreground text-sm font-semibold sm:text-base"
            >
              HBPR partnership
            </h2>
            <p className="text-muted-foreground mt-0.5 text-xs">
              Assigned HR Business Partner, cadence completion, active slot, and EPR calibration
              milestones
            </p>
          </div>
          {assignment && (
            <div className="flex flex-wrap gap-1.5">
              <Button variant="outline" size="control-sm" onClick={() => setPackOpen(true)}>
                <FileText className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                Year-end summary
              </Button>
              {assignment.can_edit_cadence && (
                <Button variant="outline" size="control-sm" onClick={() => setCadenceOpen(true)}>
                  <CalendarClock className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                  {assignment.cadence ? "Change schedule" : "Set schedule"}
                </Button>
              )}
              {canAuthor && (
                <Button size="control-sm" onClick={() => openCreate("held")}>
                  <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                  Log cadence meeting
                </Button>
              )}
            </div>
          )}
        </div>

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
              title="No HR business partner assigned yet"
              description="An administrator pairs each Line Manager with an HR business partner. Once you are paired, your cadence meetings and EPR participation are logged here."
              className="py-10"
            />
          </GlassCard>
        ) : (
          <>
            <HbprCadenceMissingBanner
              assignment={assignment}
              onSetUp={() => setCadenceOpen(true)}
            />

            <div className={cn(SCORECARD_CARD_CLASS, "overflow-hidden")}>
              <div
                className={cn(
                  SCORECARD_TINTED_HEADER_CLASS,
                  "flex flex-col gap-3 py-3 lg:flex-row lg:items-center lg:justify-between"
                )}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "flex h-10 w-10 shrink-0 items-center justify-center rounded-full border text-xs font-bold",
                      toneSurfaceClass.info
                    )}
                  >
                    {initialsFor(assignment.hbpr.name)}
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-foreground truncate text-sm font-bold">
                        {assignment.hbpr.name}
                      </p>
                      <Badge variant={CADENCE_STATUS_TONE[assignment.cadence_status]}>
                        {CADENCE_STATUS_LABELS[assignment.cadence_status]}
                      </Badge>
                    </div>
                    <p className="text-muted-foreground mt-0.5 text-xs">
                      HR business partner ·{" "}
                      {cadenceLabel(assignment.cadence, assignment.cadence_display)} · paired since{" "}
                      {formatDate(assignment.effective_from)}
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3.5 p-4 md:grid-cols-3">
                {/* Well 1: Last meeting held + Annual cadence ring */}
                <div
                  className={cn(SCORECARD_WELL_CLASS, "flex items-center justify-between gap-3")}
                >
                  <div className="min-w-0">
                    <div className="text-muted-foreground text-xs font-semibold">
                      Last meeting held
                    </div>
                    <div className="text-foreground mt-1 text-base font-bold tabular-nums">
                      {assignment.last_meeting_on
                        ? formatDate(assignment.last_meeting_on)
                        : "None yet"}
                    </div>
                    <p className="text-muted-foreground mt-1 text-xs tabular-nums">
                      Entries logged: {assignment.evidence_count}
                    </p>
                  </div>
                  {expectedAnnual != null && (
                    <ProgressRing
                      percent={cadenceCompletionPct}
                      tone="success"
                      label={`${heldSessionsCount}/${expectedAnnual}`}
                      ariaLabel={`Cadence sessions ${heldSessionsCount} of ${expectedAnnual}`}
                    />
                  )}
                </div>

                {/* Well 2: Next meeting slot */}
                <div className={cn(SCORECARD_WELL_CLASS, "flex flex-col justify-between gap-2")}>
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground text-xs font-semibold">
                        {slot?.label ?? "Next meeting"}
                      </span>
                      {slot && <Badge variant={slot.tone}>{slot.chip}</Badge>}
                    </div>
                    <div className="text-foreground mt-1 flex items-center gap-1.5 text-base font-bold tabular-nums">
                      <CalendarClock
                        className="text-muted-foreground h-3.5 w-3.5 shrink-0"
                        aria-hidden="true"
                      />
                      <span>{formatDate(assignment.next_due_on)}</span>
                    </div>
                    {assignment.next_due_moved_from && (
                      <p className="text-muted-foreground mt-1 text-xs">
                        Moved from {formatDate(assignment.next_due_moved_from)} (public holiday)
                      </p>
                    )}
                  </div>

                  {canAuthor && assignment.next_due_on && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button size="control-sm" onClick={() => openCreate("held")}>
                        Meeting held
                      </Button>
                      <Button
                        variant="outline"
                        size="control-sm"
                        disabled={!dueReached}
                        title={
                          dueReached ? undefined : "Available once the meeting date has arrived"
                        }
                        onClick={() => openCreate("cancelled")}
                      >
                        Cancel meeting
                      </Button>
                      <span className="text-muted-foreground text-xs">
                        Due {formatDate(assignment.next_due_on)}. Cancelling needs a reason and
                        moves to the next slot.
                      </span>
                    </div>
                  )}
                </div>

                {/* Well 3: EPR milestones */}
                <div className={cn(SCORECARD_WELL_CLASS, "flex flex-col justify-between gap-2")}>
                  <div className="text-muted-foreground text-xs font-semibold">EPR milestones</div>
                  <div className="space-y-1.5 text-xs">
                    <div className="border-line-subtle bg-card flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5">
                      <span className="text-foreground inline-flex items-center gap-1.5 font-medium">
                        {assignment.epr_mid_year ? (
                          <CheckCircle2
                            className={cn("h-3.5 w-3.5", toneTextClass.success)}
                            aria-hidden="true"
                          />
                        ) : (
                          <Clock3
                            className={cn("h-3.5 w-3.5", toneTextClass.warning)}
                            aria-hidden="true"
                          />
                        )}
                        <span>Mid-year EPR</span>
                      </span>
                      <Badge variant={assignment.epr_mid_year ? "success" : "warning"}>
                        Mid-year EPR: {assignment.epr_mid_year ? "logged" : "not logged"}
                      </Badge>
                    </div>
                    <div className="border-line-subtle bg-card flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5">
                      <span className="text-foreground inline-flex items-center gap-1.5 font-medium">
                        {assignment.epr_year_end ? (
                          <CheckCircle2
                            className={cn("h-3.5 w-3.5", toneTextClass.success)}
                            aria-hidden="true"
                          />
                        ) : (
                          <Clock3
                            className={cn("h-3.5 w-3.5", toneTextClass.warning)}
                            aria-hidden="true"
                          />
                        )}
                        <span>Year-end EPR</span>
                      </span>
                      <Badge variant={assignment.epr_year_end ? "success" : "warning"}>
                        Year-end EPR: {assignment.epr_year_end ? "logged" : "not logged"}
                      </Badge>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <SectionBand
              divider
              title="Cadence Meeting History"
              description={`${evidence.length} ${evidence.length === 1 ? "entry" : "entries"} logged for ${year}`}
              actions={
                evidence.length > 0 ? (
                  <div className="w-full sm:w-64">
                    <SearchField
                      controlSize="sm"
                      aria-label="Search cadence meeting history"
                      placeholder="Search meeting history…"
                      value={historySearch}
                      onChange={setHistorySearch}
                    />
                  </div>
                ) : undefined
              }
            >
              {evidence.length === 0 ? (
                <InfoCallout
                  tone="info"
                  icon={<History className="h-4 w-4" aria-hidden="true" />}
                  label={`Nothing logged for ${year}`}
                >
                  {canAuthor ? (
                    <span className="text-muted-foreground min-w-0">
                      Record your cadence meetings and EPR participation to start the log.
                    </span>
                  ) : undefined}
                </InfoCallout>
              ) : filteredEvidence.length === 0 ? (
                <GlassCard animateOnMount={false} className="p-6 text-center">
                  <p className="text-muted-foreground text-xs">
                    No cadence entries match your search.
                  </p>
                </GlassCard>
              ) : (
                <GroupedEvidenceList
                  rows={filteredEvidence}
                  renderRow={(row) => (
                    <GlassCard animateOnMount={false} className="p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-medium tabular-nums">
                              {formatDate(row.occurred_on)}
                            </span>
                            {row.status === "cancelled" && (
                              <Badge variant="warning">Cancelled</Badge>
                            )}
                          </div>
                          {row.reporting_year && (
                            <p className="text-muted-foreground mt-1 text-xs">
                              Reporting {row.reporting_year}
                            </p>
                          )}
                        </div>
                        {canAuthor && (
                          <Button
                            variant="ghost"
                            size="control-sm"
                            onClick={() => openEdit(row)}
                            aria-label={`Edit ${EVIDENCE_KIND_LABELS[row.kind]} on ${formatDate(row.occurred_on)}`}
                          >
                            <Pencil className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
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
              )}
            </SectionBand>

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

            <EvidencePackDialog
              key={`${assignment.id}:${year}`}
              open={packOpen}
              assignmentId={assignment.id}
              year={year}
              onOpenChange={setPackOpen}
              load={() => loadEvidencePack(assignment.id, year)}
            />
          </>
        )}
      </div>
    </section>
  );
};

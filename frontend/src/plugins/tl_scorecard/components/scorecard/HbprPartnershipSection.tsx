import React, { useMemo, useState } from "react";
import {
  CalendarCheck2,
  CalendarClock,
  CheckCircle2,
  Clock3,
  ExternalLink,
  FileText,
  Handshake,
  History,
  Pencil,
  Plus,
  XCircle,
} from "lucide-react";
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
  textToneFor,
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
                data-testid="hbpr-hero-header"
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
                      <span
                        className={cn(
                          "text-xs font-semibold",
                          toneTextClass[textToneFor(CADENCE_STATUS_TONE[assignment.cadence_status])]
                        )}
                      >
                        {CADENCE_STATUS_LABELS[assignment.cadence_status]}
                      </span>
                    </div>
                    <p className="text-muted-foreground mt-0.5 text-xs">
                      HR business partner ·{" "}
                      {cadenceLabel(assignment.cadence, assignment.cadence_display)} · paired since{" "}
                      {formatDate(assignment.effective_from)}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Button variant="outline" size="control-xs" onClick={() => setPackOpen(true)}>
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                    Year-end summary
                  </Button>
                  {assignment.can_edit_cadence && (
                    <Button
                      variant="outline"
                      size="control-xs"
                      onClick={() => setCadenceOpen(true)}
                    >
                      <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                      {assignment.cadence ? "Change schedule" : "Set schedule"}
                    </Button>
                  )}
                  {canAuthor && (
                    <Button size="control-xs" onClick={() => openCreate("held")}>
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      Log cadence meeting
                    </Button>
                  )}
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
                      {expectedAnnual != null
                        ? `${heldSessionsCount} of ${expectedAnnual} annual sessions logged`
                        : `Entries logged: ${assignment.evidence_count}`}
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
                        {slot?.label ?? "This month's slot"}
                      </span>
                      {slot && (
                        <span
                          className={cn(
                            "text-xs font-semibold",
                            toneTextClass[textToneFor(slot.tone)]
                          )}
                        >
                          {slot.chip}
                        </span>
                      )}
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
                      <Button size="control-xs" onClick={() => openCreate("held")}>
                        <CalendarCheck2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Mark held
                      </Button>
                      <Button
                        variant="outline"
                        size="control-xs"
                        disabled={!dueReached}
                        title={
                          dueReached
                            ? "Cancelling needs a reason and moves to the next slot."
                            : "Available once the meeting date has arrived"
                        }
                        onClick={() => openCreate("cancelled")}
                      >
                        Cancel meeting
                      </Button>
                    </div>
                  )}
                </div>

                {/* Well 3: EPR milestones */}
                <div className={cn(SCORECARD_WELL_CLASS, "flex flex-col justify-between gap-2")}>
                  <div className="text-muted-foreground text-xs font-semibold">EPR milestones</div>
                  <div className="space-y-1.5 text-xs">
                    <div className="border-line-subtle bg-card flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5">
                      <span className="flex min-w-0 items-center gap-2">
                        {assignment.epr_mid_year ? (
                          <CheckCircle2
                            className={cn("h-3.5 w-3.5 shrink-0", toneTextClass.success)}
                            aria-hidden="true"
                          />
                        ) : (
                          <Clock3
                            className={cn("h-3.5 w-3.5 shrink-0", toneTextClass.warning)}
                            aria-hidden="true"
                          />
                        )}
                        <span className="text-foreground font-medium">Mid-year EPR</span>
                      </span>
                      <span
                        className={cn(
                          "shrink-0 text-xs font-semibold",
                          toneTextClass[assignment.epr_mid_year ? "success" : "warning"]
                        )}
                      >
                        {assignment.epr_mid_year ? "Logged" : "Not logged"}
                      </span>
                    </div>
                    <div className="border-line-subtle bg-card flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5">
                      <span className="flex min-w-0 items-center gap-2">
                        {assignment.epr_year_end ? (
                          <CheckCircle2
                            className={cn("h-3.5 w-3.5 shrink-0", toneTextClass.success)}
                            aria-hidden="true"
                          />
                        ) : (
                          <Clock3
                            className={cn("h-3.5 w-3.5 shrink-0", toneTextClass.warning)}
                            aria-hidden="true"
                          />
                        )}
                        <span className="text-foreground font-medium">Year-end EPR</span>
                      </span>
                      <span
                        className={cn(
                          "shrink-0 text-xs font-semibold",
                          toneTextClass[assignment.epr_year_end ? "success" : "warning"]
                        )}
                      >
                        {assignment.epr_year_end ? "Logged" : "Not logged"}
                      </span>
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
                  listClassName="border-line-subtle bg-card divide-line-subtle divide-y overflow-hidden rounded-xl border shadow-[var(--shadow-card)]"
                  header={
                    <div className="text-muted-foreground hidden gap-4 px-4 py-2 text-xs font-semibold sm:grid sm:grid-cols-[118px_minmax(0,1fr)_110px_auto]">
                      <span>Date</span>
                      <span>Session &amp; follow-ups</span>
                      <span>Status</span>
                      <span />
                    </div>
                  }
                  renderRow={(row) => (
                    <div className="grid gap-2 px-4 py-3 sm:grid-cols-[118px_minmax(0,1fr)_110px_auto] sm:items-start sm:gap-4">
                      <div className="min-w-0">
                        <span className="text-sm font-medium tabular-nums">
                          {formatDate(row.occurred_on)}
                        </span>
                        {row.reporting_year && (
                          <p className="text-muted-foreground mt-0.5 text-xs">
                            Reporting {row.reporting_year}
                          </p>
                        )}
                      </div>
                      <div className="min-w-0">
                        {row.shared_summary && (
                          <p className="text-sm break-words whitespace-pre-line">
                            {row.shared_summary}
                          </p>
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
                      <div className="min-w-0">
                        {row.status === "cancelled" ? (
                          <span
                            title={row.cancel_reason ?? undefined}
                            className={cn(
                              "inline-flex items-center gap-1.5 text-xs font-semibold",
                              toneTextClass.warning
                            )}
                          >
                            <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            Cancelled
                          </span>
                        ) : (
                          <span
                            className={cn(
                              "inline-flex items-center gap-1.5 text-xs font-semibold",
                              toneTextClass.success
                            )}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            Held
                          </span>
                        )}
                        {row.status === "cancelled" && row.cancel_reason && (
                          <p className="text-muted-foreground mt-1 text-xs break-words whitespace-pre-line">
                            {row.cancel_reason}
                          </p>
                        )}
                      </div>
                      {canAuthor && (
                        <Button
                          variant="outline"
                          size="control-xs"
                          className="justify-self-start sm:justify-self-end"
                          onClick={() => openEdit(row)}
                          aria-label={`Edit ${EVIDENCE_KIND_LABELS[row.kind]} on ${formatDate(row.occurred_on)}`}
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          Edit
                        </Button>
                      )}
                    </div>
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

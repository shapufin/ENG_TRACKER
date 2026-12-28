import React, { useState } from "react";
import { CalendarClock, CheckCircle2, Clock3, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { toneSurfaceClass, toneTextClass } from "@/components/ui/tone";
import { cn } from "@/lib/utils";
import type {
  HbprCadencePayload,
  HbprPartnership,
  YearEndEvidencePack,
} from "../../types/tlScorecard";
import {
  CADENCE_STATUS_LABELS,
  CADENCE_STATUS_TONE,
  textToneFor,
  cadenceLabel,
  formatDate,
  nextMeetingSlot,
} from "../hbpr/hbprMeta";
import { EvidencePackDialog } from "./EvidencePackDialog";
import { HbprCadenceDialog } from "./HbprCadenceDialog";
import { HbprCadenceMissingBanner } from "./HbprCadenceMissingBanner";
import {
  SCORECARD_CARD_CLASS,
  SCORECARD_TINTED_HEADER_CLASS,
  SCORECARD_WELL_CLASS,
} from "./primitives";

interface HbprPartnershipSectionProps {
  partnership: HbprPartnership | undefined;
  year: number;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  /** Changes the meeting schedule; offered only when the server says `can_edit_cadence`. */
  onUpdateCadence: (data: HbprCadencePayload) => Promise<void>;
  /** Fetches the packaged year-end evidence summary for an assignment+year. */
  loadEvidencePack: (assignmentId: number, year: number) => Promise<YearEndEvidencePack>;
  /** More actions on the schedule, after "Change schedule". */
  scheduleActions?: React.ReactNode;
}

const initialsFor = (name: string): string => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "HB";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

/**
 * The Line Manager's HBPR and the squad meeting schedule: status, next slot and EPR milestones.
 * Nothing without an HBPR.
 */
export const HbprPartnershipSection: React.FC<HbprPartnershipSectionProps> = ({
  partnership,
  year,
  isLoading,
  isError,
  onRetry,
  onUpdateCadence,
  loadEvidencePack,
  scheduleActions,
}) => {
  const [packOpen, setPackOpen] = useState(false);
  const [cadenceOpen, setCadenceOpen] = useState(false);

  const assignment = partnership?.assignment ?? null;
  if (!isError && !isLoading && !assignment) return null;
  const slot = assignment
    ? nextMeetingSlot(assignment.next_due_on, assignment.cadence_status)
    : null;

  return (
    <section aria-labelledby="hbpr-partnership" className="space-y-6">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2
              id="hbpr-partnership"
              className="text-foreground text-sm font-semibold sm:text-base"
            >
              HBPR and schedule
            </h2>
            <p className="text-muted-foreground mt-0.5 text-xs">
              Your HR Business Partner, the squad meeting schedule and EPR milestones
            </p>
          </div>
        </div>

        {isError ? (
          <ErrorCard title="Could not load your HBPR" onRetry={onRetry} />
        ) : isLoading ? (
          <div aria-busy="true" className="space-y-2">
            <span className="sr-only">Loading your HBPR…</span>
            <div className="bg-muted/40 h-24 animate-pulse rounded-xl border" />
            <div className="bg-muted/40 h-20 animate-pulse rounded-xl border" />
          </div>
        ) : !assignment ? null : (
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
                  {scheduleActions}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3.5 p-4 md:grid-cols-3">
                {/* Well 1: Last meeting held */}
                <div className={SCORECARD_WELL_CLASS}>
                  <div className="text-muted-foreground text-xs font-semibold">
                    Last meeting held
                  </div>
                  <div className="text-foreground mt-1 text-base font-bold tabular-nums">
                    {assignment.last_meeting_on
                      ? formatDate(assignment.last_meeting_on)
                      : "None yet"}
                  </div>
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
                    {assignment.cadence_status === "paused" && (
                      <p className="text-muted-foreground mt-1 text-xs">
                        Paused: you have no direct report.
                      </p>
                    )}
                  </div>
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

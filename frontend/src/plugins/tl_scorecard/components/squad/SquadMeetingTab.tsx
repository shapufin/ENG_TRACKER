import React from "react";
import { HbprPartnershipSection } from "../scorecard/HbprPartnershipSection";
import type {
  HbprCadencePayload,
  HbprEvidence,
  HbprEvidencePayload,
  HbprPartnership,
  YearEndEvidencePack,
} from "../../types/tlScorecard";
import { EprParticipationSection } from "./EprParticipationSection";
import { RemoveSquadSchedule } from "./RemoveSquadSchedule";
import { SquadHistory } from "./SquadHistory";
import { SquadMeetingActions } from "./SquadMeetingActions";
import { SquadSchedule } from "./SquadSchedule";

interface SquadMeetingTabProps {
  leaderId: number;
  /** A Line Manager, or a Manager with direct reports. */
  canStart: boolean;
  /** A Line Manager: only they have a squad schedule to skip a slot of. */
  canPlan: boolean;
  /** Only the assigned Line Manager (and staff) may author EPR participation. */
  canAuthor: boolean;
  year: number;
  partnership: HbprPartnership | undefined;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  /** Every evidence row of the viewer; the EPR section picks its own. */
  evidence: HbprEvidence[];
  onCreate: (data: HbprEvidencePayload) => Promise<void>;
  onUpdate: (id: number, data: HbprEvidencePayload) => Promise<void>;
  onUpdateCadence: (data: HbprCadencePayload) => Promise<void>;
  loadEvidencePack: (assignmentId: number, year: number) => Promise<YearEndEvidencePack>;
}

/** The Squad Meeting tab: the HBPR and schedule, starting one, the history, EPR participation. */
export const SquadMeetingTab: React.FC<SquadMeetingTabProps> = ({
  leaderId,
  canStart,
  canPlan,
  canAuthor,
  year,
  partnership,
  isLoading,
  isError,
  onRetry,
  evidence,
  onCreate,
  onUpdate,
  onUpdateCadence,
  loadEvidencePack,
}) => {
  const assignment = partnership?.assignment ?? null;
  return (
    <div className="space-y-6">
      <HbprPartnershipSection
        partnership={partnership}
        year={year}
        isLoading={isLoading}
        isError={isError}
        onRetry={onRetry}
        onUpdateCadence={onUpdateCadence}
        loadEvidencePack={loadEvidencePack}
        scheduleActions={canPlan && <RemoveSquadSchedule size="control-xs" />}
      />
      {canPlan && !assignment && !isLoading && !isError && <SquadSchedule />}
      {canStart && <SquadMeetingActions canPlan={canPlan} />}
      <SquadHistory key={year} leaderId={leaderId} year={year} evidence={evidence} />
      {assignment && (
        <EprParticipationSection
          assignmentId={assignment.id}
          year={year}
          evidence={evidence}
          canAuthor={canAuthor}
          onCreate={onCreate}
          onUpdate={onUpdate}
        />
      )}
    </div>
  );
};

import React from "react";
import { SegmentedSwitch } from "@/components/ui/SegmentedSwitch";
import type { HbprEvidenceKind } from "../../types/tlScorecard";
import { EPR_KINDS, EVIDENCE_KIND_GROUP_LABELS } from "./hbprMeta";

export type EvidenceKindValue = Exclude<HbprEvidenceKind, "cadence_meeting"> | "all";

interface EvidenceKindFilterProps {
  value: EvidenceKindValue;
  onChange: (value: EvidenceKindValue) => void;
}

/** Separates the two EPR participations; meetings are in the history above them. */
export const EvidenceKindFilter: React.FC<EvidenceKindFilterProps> = ({ value, onChange }) => (
  <SegmentedSwitch<EvidenceKindValue>
    ariaLabel="Filter by EPR participation"
    className="max-w-full flex-wrap"
    value={value}
    onChange={onChange}
    options={(["all", ...EPR_KINDS] as const).map((kind) => ({
      value: kind,
      label: kind === "all" ? "All" : EVIDENCE_KIND_GROUP_LABELS[kind],
    }))}
  />
);

import React from "react";
import { SegmentedSwitch } from "@/components/ui/SegmentedSwitch";
import type { HbprEvidenceKind } from "../../types/tlScorecard";
import { EVIDENCE_KIND_GROUP_LABELS, EVIDENCE_KIND_ORDER } from "./hbprMeta";

export type EvidenceKindValue = HbprEvidenceKind | "all";

interface EvidenceKindFilterProps {
  value: EvidenceKindValue;
  onChange: (value: EvidenceKindValue) => void;
}

/** Separates cadence meetings from the two EPR participations in the log. */
export const EvidenceKindFilter: React.FC<EvidenceKindFilterProps> = ({ value, onChange }) => (
  <SegmentedSwitch<EvidenceKindValue>
    ariaLabel="Filter by meeting type"
    className="max-w-full flex-wrap"
    value={value}
    onChange={onChange}
    options={(["all", ...EVIDENCE_KIND_ORDER] as const).map((kind) => ({
      value: kind,
      label: kind === "all" ? "All" : EVIDENCE_KIND_GROUP_LABELS[kind],
    }))}
  />
);

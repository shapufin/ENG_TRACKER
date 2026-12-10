import React, { useId, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { HbprEvidenceKind } from "../../types/tlScorecard";
import {
  EVIDENCE_KIND_GROUP_LABELS,
  EVIDENCE_KIND_ORDER,
  EVIDENCE_KIND_TONE,
} from "../hbpr/hbprMeta";

/** More rows than this in one group collapse behind "Show all". */
const COLLAPSED_ROWS = 6;

interface EvidenceLike {
  id: number;
  kind: HbprEvidenceKind;
  occurred_on: string;
}

interface GroupedEvidenceListProps<T extends EvidenceLike> {
  rows: T[];
  chronological?: boolean;
  renderRow: (row: T) => React.ReactNode;
}

const Group = <T extends EvidenceLike>({
  kind,
  rows,
  renderRow,
}: {
  kind?: HbprEvidenceKind;
  rows: T[];
  renderRow: (row: T) => React.ReactNode;
}) => {
  const [expanded, setExpanded] = useState(false);
  const headingId = useId();
  const shown = expanded ? rows : rows.slice(0, COLLAPSED_ROWS);
  return (
    <div
      className="space-y-2"
      role={kind ? "region" : undefined}
      aria-labelledby={kind ? headingId : undefined}
    >
      {kind && (
        <div className="flex items-center gap-2">
          <h3 id={headingId} className="text-sm font-semibold">
            {EVIDENCE_KIND_GROUP_LABELS[kind]}
          </h3>
          <Badge variant={EVIDENCE_KIND_TONE[kind]} className="tabular-nums">
            {rows.length}
          </Badge>
        </div>
      )}
      {rows.length === 0 ? (
        <p className="text-muted-foreground text-sm">Nothing logged yet</p>
      ) : (
        <ol className={kind ? "space-y-3" : "border-border ml-2 space-y-3 border-l pl-4"}>
          {shown.map((row) => (
            <li
              key={row.id}
              className={
                kind
                  ? undefined
                  : "before:bg-primary relative before:absolute before:top-5 before:-left-[21px] before:size-2 before:rounded-full"
              }
            >
              {renderRow(row)}
            </li>
          ))}
        </ol>
      )}
      {rows.length > COLLAPSED_ROWS && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? "Show fewer" : `Show all ${rows.length}`}
        </Button>
      )}
    </div>
  );
};

/**
 * One section per meeting type (cadence, mid-year EPR, year-end EPR), newest
 * first, so a year of evidence reads as three short lists instead of one long
 * interleaved one. Presentation only: the caller owns the row body.
 */
export const GroupedEvidenceList = <T extends EvidenceLike>({
  rows,
  chronological,
  renderRow,
}: GroupedEvidenceListProps<T>) =>
  chronological ? (
    <Group rows={rows} renderRow={renderRow} />
  ) : (
    <div className="space-y-6">
      {EVIDENCE_KIND_ORDER.map((kind) => (
        <Group
          key={kind}
          kind={kind}
          renderRow={renderRow}
          rows={rows
            .filter((row) => row.kind === kind)
            .sort((a, b) => b.occurred_on.localeCompare(a.occurred_on))}
        />
      ))}
    </div>
  );

import React, { useEffect, useRef, useState } from "react";
import { ExternalLink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type {
  YearEndEmployeeEpr,
  YearEndEmployeeStage,
  YearEndEvidencePack,
} from "../../types/tlScorecard";
import { cadenceLabel, formatDate } from "../hbpr/hbprMeta";
import { downloadBlobResponse } from "@/lib/download";
import { exportService } from "@/services/exportService";

interface EvidencePackDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Fetches the pack for the assignment+year (the section wires the service). */
  load: () => Promise<YearEndEvidencePack>;
  assignmentId: number;
  year: number;
}

type PackState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; pack: YearEndEvidencePack };

/** Fetches on mount — Radix unmounts closed dialog content, so this re-runs
 * fresh every time the dialog opens. The ref keeps `load` readable without
 * letting an inline parent's prop identity retrigger the fetch. */
const PackContent: React.FC<{ load: () => Promise<YearEndEvidencePack> }> = ({ load }) => {
  const [state, setState] = useState<PackState>({ status: "loading" });
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  }, [load]);

  useEffect(() => {
    let cancelled = false;
    loadRef
      .current()
      .then((pack) => !cancelled && setState({ status: "ready", pack }))
      .catch(() => !cancelled && setState({ status: "error" }));
    return () => {
      cancelled = true;
    };
  }, []);

  if (state.status === "loading") {
    return (
      <div aria-busy="true" className="space-y-2">
        <span className="sr-only">Loading the year-end summary…</span>
        <div className="bg-muted/40 h-16 animate-pulse rounded-lg border" />
        <div className="bg-muted/40 h-24 animate-pulse rounded-lg border" />
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <p role="alert" className="text-tone-danger-text text-sm">
        Could not load the year-end summary. Close and try again.
      </p>
    );
  }
  const pack = state.pack;
  return <PackBody pack={pack} />;
};

const EvidenceRow: React.FC<{ row: NonNullable<YearEndEvidencePack["epr_mid_year"]> }> = ({
  row,
}) => (
  <li className="border-line-subtle rounded-lg border p-3">
    <p className="text-sm font-medium tabular-nums">
      {formatDate(row.occurred_on)}
      {row.source === "earlier" && (
        <span className="text-muted-foreground font-normal"> · earlier entry</span>
      )}
    </p>
    {row.shared_summary && (
      <p className="mt-1 text-sm break-words whitespace-pre-line">{row.shared_summary}</p>
    )}
    {row.action_items && (
      <div className="mt-1">
        <p className="text-muted-foreground text-xs font-medium">Action items</p>
        <p className="mt-0.5 text-xs break-words whitespace-pre-line">{row.action_items}</p>
      </div>
    )}
    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
      {row.reference_url && (
        <a
          href={row.reference_url}
          target="_blank"
          rel="noreferrer noopener"
          className="text-primary inline-flex items-center gap-1 text-xs font-medium underline-offset-4 hover:underline"
        >
          <ExternalLink className="h-3 w-3" aria-hidden="true" />
          Reference
        </a>
      )}
      {row.recorded_by_name && (
        <span className="text-muted-foreground text-xs">recorded by {row.recorded_by_name}</span>
      )}
    </div>
  </li>
);

const PackBody: React.FC<{ pack: YearEndEvidencePack }> = ({ pack }) => (
  <div className="space-y-4">
    <h3 className="text-sm font-semibold">{pack.year} year-end summary</h3>
    <div className="text-sm">
      <p>
        <span className="font-medium">{pack.assignment.albanian_tl_name}</span>
        <span className="text-muted-foreground"> · HR business partner: </span>
        <span className="font-medium">{pack.assignment.hbpr_name}</span>
      </p>
      <p className="text-muted-foreground mt-0.5 text-xs">
        {cadenceLabel(pack.assignment.cadence)}
        {pack.assignment.cadence && " cadence"} · since {formatDate(pack.assignment.effective_from)}
        {pack.assignment.effective_to && ` · ended ${formatDate(pack.assignment.effective_to)}`}
      </p>
      <p className="text-muted-foreground mt-0.5 text-xs">
        Expected meetings use the current schedule.
      </p>
    </div>

    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      <div className="border-line-subtle rounded-lg border p-3">
        <p className="text-muted-foreground text-xs">Squad Meetings</p>
        <p className="mt-0.5 text-lg font-semibold tabular-nums">
          {pack.cadence_held}/{pack.cadence_expected}
        </p>
        {(pack.cadence_cancelled ?? 0) > 0 && (
          <p className="text-muted-foreground mt-0.5 text-xs">
            {pack.cadence_cancelled} skipped or cancelled
          </p>
        )}
      </div>
      <div className="border-line-subtle rounded-lg border p-3">
        <p className="text-muted-foreground text-xs">Coverage</p>
        <p className="mt-0.5 text-lg font-semibold tabular-nums">
          {pack.coverage_pct !== null ? `${pack.coverage_pct}%` : "—"}
        </p>
      </div>
      <div className="border-line-subtle col-span-2 rounded-lg border p-3 sm:col-span-1">
        <p className="text-muted-foreground text-xs">EPR participation</p>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          <Badge variant={pack.epr_mid_year ? "success" : "warning"}>
            {pack.epr_mid_year ? "Mid-year: logged" : "Mid-year EPR participation: not logged"}
          </Badge>
          <Badge variant={pack.epr_year_end ? "success" : "warning"}>
            {pack.epr_year_end ? "Year-end: logged" : "Year-end EPR participation: not logged"}
          </Badge>
        </div>
      </div>
    </div>

    {pack.meetings.length > 0 && (
      <div>
        <h3 className="text-muted-foreground flex items-center gap-1.5 text-xs font-semibold">
          Squad Meetings ({pack.meetings.length})
        </h3>
        <ul className="mt-2 space-y-2">
          {pack.meetings.map((row) => (
            <EvidenceRow key={`${row.source}-${row.id}`} row={row} />
          ))}
        </ul>
      </div>
    )}

    <EmployeeEprTable rows={pack.employee_epr ?? []} />

    {[pack.epr_mid_year, pack.epr_year_end].some(Boolean) && (
      <div>
        <h3 className="text-muted-foreground flex items-center gap-1.5 text-xs font-semibold">
          EPR participation
        </h3>
        <ul className="mt-2 space-y-2">
          {[pack.epr_mid_year, pack.epr_year_end]
            .filter((r): r is NonNullable<typeof r> => r !== null)
            .map((row) => (
              <EvidenceRow key={row.id} row={row} />
            ))}
        </ul>
      </div>
    )}
  </div>
);

const StageCell: React.FC<{ stage: YearEndEmployeeStage | null }> = ({ stage }) =>
  stage === null ? (
    <Badge variant="outline">Not held</Badge>
  ) : (
    <Badge variant={stage.hbpr_present ? "success" : "warning"}>
      {stage.hbpr_present ? "HBPR present" : "HBPR absent"} · {stage.completed_on}
    </Badge>
  );

/** Each employee's Mid-year and Final Review, and whether the HBPR attended. */
const EmployeeEprTable: React.FC<{ rows: YearEndEmployeeEpr[] }> = ({ rows }) => {
  if (rows.length === 0) return null;
  const present = (pick: (row: YearEndEmployeeEpr) => YearEndEmployeeStage | null) =>
    rows.filter((row) => pick(row)?.hbpr_present).length;
  return (
    <div>
      <h3 className="text-muted-foreground flex items-center gap-1.5 text-xs font-semibold">
        Employee EPR meetings
      </h3>
      <p className="text-muted-foreground mt-1 text-xs">
        HBPR present: Mid-year {present((row) => row.mid_year)}/{rows.length}, Final Review{" "}
        {present((row) => row.final_review)}/{rows.length}
      </p>
      <ul className="divide-line-subtle mt-2 divide-y">
        {rows.map((row) => (
          <li key={row.user_id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
            <span className="min-w-0 flex-1 truncate font-medium">{row.user_name}</span>
            <span className="text-muted-foreground text-xs">Mid-year</span>
            <StageCell stage={row.mid_year} />
            <span className="text-muted-foreground text-xs">Final</span>
            <StageCell stage={row.final_review} />
          </li>
        ))}
      </ul>
    </div>
  );
};

/**
 * The packaged per-assignment+year summary the Line Manager hands to their
 * manager at year-end review: Squad Meetings held vs expected and both EPR
 * participations. Read-only — corrections go through the evidence list.
 */
export const EvidencePackDialog: React.FC<EvidencePackDialogProps> = ({
  open,
  onOpenChange,
  load,
  assignmentId,
  year,
}) => {
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  async function downloadPdf() {
    setExporting(true);
    setExportError(null);
    try {
      const { blob, filename } = await exportService.renderPdf("tl_scorecard.evidence", {
        assignment: assignmentId,
        year,
      });
      downloadBlobResponse(blob, filename);
    } catch (error) {
      setExportError(
        error instanceof Error ? error.message : "Could not download the evidence pack."
      );
    } finally {
      setExporting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>Year-end summary</DialogTitle>
          <DialogDescription>
            Squad Meetings held against expected, and EPR participation, for this assignment — the
            summary to hand over at year-end review.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <PackContent load={load} />
          {exportError && (
            <p role="alert" className="text-tone-danger-text mt-2 text-sm">
              {exportError}
            </p>
          )}
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button onClick={downloadPdf} disabled={exporting}>
            {exporting ? "Downloading…" : "Download PDF"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

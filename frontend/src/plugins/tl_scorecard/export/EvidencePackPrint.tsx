import { PrintCover } from "@/export/components/PrintCover";
import { PrintKpiStrip } from "@/export/components/PrintKpiStrip";
import { PrintTable } from "@/export/components/PrintTable";
import type { PrintBodyProps } from "@/export/printBodies";
import { cadenceLabel, formatDate } from "../components/hbpr/hbprMeta";
import type {
  YearEndEmployeeStage,
  YearEndEvidencePack,
  YearEndPackEvidenceRow,
} from "../types/tlScorecard";

type EvidencePayload = {
  subject: string;
  period: string;
  viewer: string;
  generated_at: string;
  pack: YearEndEvidencePack;
};
type EvidenceRow = YearEndPackEvidenceRow & { kind: string };

const stageText = (stage: YearEndEmployeeStage | null) =>
  stage
    ? `${formatDate(stage.completed_on)} · ${stage.hbpr_present ? "HBPR present" : "HBPR absent"}`
    : "Not held";

export default function EvidencePackPrint({ payload }: PrintBodyProps) {
  const { subject, period, viewer, generated_at, pack } = payload as EvidencePayload;
  const rows: EvidenceRow[] = [
    ...pack.meetings.map((row) => ({
      ...row,
      kind: row.source === "earlier" ? "Squad Meeting (earlier entry)" : "Squad Meeting",
    })),
    ...(pack.cancelled_meetings ?? []).map((row) => ({
      ...row,
      kind: row.source === "skipped" ? "Skipped Squad Meeting" : "Cancelled Squad Meeting",
    })),
    ...(pack.epr_mid_year ? [{ ...pack.epr_mid_year, kind: "Mid-year EPR" }] : []),
    ...(pack.epr_year_end ? [{ ...pack.epr_year_end, kind: "Year-end EPR" }] : []),
  ];
  const assignment = pack.assignment;
  return (
    <>
      <PrintCover
        title="Year-end Evidence Pack"
        subject={subject}
        period={period}
        viewer={viewer}
        generatedAt={generated_at}
        confidentiality="Confidential · HBPR governance evidence"
      />
      <p>HR business partner {assignment.hbpr_name ?? "—"}</p>
      <p>
        {cadenceLabel(assignment.cadence)} · {formatDate(assignment.effective_from)}
        {assignment.effective_to ? ` – ${formatDate(assignment.effective_to)}` : " – present"}
      </p>
      <PrintKpiStrip
        items={[
          { label: "Squad Meetings held", value: pack.cadence_held },
          {
            label: "Expected meetings",
            value: pack.cadence_expected,
            delta: "Based on the meeting schedule",
          },
          { label: "Coverage", value: pack.coverage_pct === null ? "—" : `${pack.coverage_pct}%` },
          { label: "Skipped or cancelled", value: pack.cadence_cancelled ?? 0 },
        ]}
      />
      <p>
        Mid-year EPR participation {pack.epr_mid_year ? "logged" : "not logged"}. Year-end EPR
        participation {pack.epr_year_end ? "logged" : "not logged"}.
      </p>
      {rows.length > 0 && (
        <PrintTable
          caption="Squad Meetings and EPR participation"
          rows={rows}
          rowKey={(row) => `${row.kind}-${row.id}`}
          columns={[
            { id: "kind", label: "Event", cell: (row) => row.kind },
            { id: "date", label: "Date", cell: (row) => formatDate(row.occurred_on) },
            { id: "recorder", label: "Recorded by", cell: (row) => row.recorded_by_name ?? "—" },
            {
              id: "summary",
              label: "Summary / reason",
              width: "27%",
              cell: (row) => row.cancel_reason || row.shared_summary || "—",
            },
            {
              id: "actions",
              label: "Action items",
              width: "21%",
              cell: (row) => row.action_items || "—",
            },
            { id: "reference", label: "Reference", cell: (row) => row.reference_url || "—" },
          ]}
        />
      )}
      {pack.employee_epr.length > 0 && (
        <PrintTable
          caption="Employee EPR meetings"
          rows={pack.employee_epr}
          rowKey={(row) => row.user_id}
          columns={[
            { id: "name", label: "Employee", cell: (row) => row.user_name ?? "—" },
            { id: "mid", label: "Mid-year", cell: (row) => stageText(row.mid_year) },
            { id: "final", label: "Final review", cell: (row) => stageText(row.final_review) },
          ]}
        />
      )}
    </>
  );
}

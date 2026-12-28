import type { ReactNode } from "react";
import { PrintTable } from "@/export/components/PrintTable";
import type { PrintBodyProps } from "@/export/printBodies";
import {
  ScorecardPrintCharts,
  ScorecardPrintHeader,
  type ScorecardPrintData,
} from "./TLScorecardVisualPrint";

type Cycle = {
  employee: string;
  goal_setting_done: boolean;
  goal_setting_on: string | null;
  mid_year_done: boolean;
  mid_year_on: string | null;
  hbpr_mid_year: boolean;
  final_review_done: boolean;
  final_review_on: string | null;
  hbpr_final_review: boolean;
  goal_titles: string[];
};
type StageEvidence = {
  employee: string;
  stage: string;
  completed_on: string | null;
  recorded_by: string;
  hbpr_present: boolean;
  shared_with_employee: boolean;
  summary: string;
  reference_url: string;
};
type PartnershipEvidence = {
  kind_display: string;
  occurred_on: string;
  status: string;
  cancel_reason: string;
  recorded_by: string;
  shared_summary: string;
  action_items: string;
};
type ReportData = ScorecardPrintData & {
  kpis: {
    area: string;
    metric: string;
    kind: string;
    value: number | null;
    target: number | null;
    status: string;
  }[];
  governance: {
    epr_cycles: Cycle[];
    epr_stage_evidence: StageEvidence[];
    open_pips: {
      employee: string;
      status: string;
      start_date: string;
      approved: boolean;
      shared_notes: string;
    }[];
    open_absences: { employee: string; absence_date: string; reason: string }[];
    pending_promotions: { employee: string; nominated_on: string }[];
    onboarding?: { name: string; due: string; met_on: string | null }[];
  };
  hbpr_evidence: PartnershipEvidence[];
};

const valueText = (value: number | null, kind: string) =>
  value === null ? "—" : `${value}${kind === "pct" ? "%" : ""}`;
const stageText = (date: string | null, done: boolean, attended = false) =>
  date ? `${date}${attended ? " (HBPR)" : ""}` : done ? "Done" : "Pending";
const statusText = (status: string) =>
  status === "cancelled" ? "Cancelled" : status === "skipped" ? "Skipped" : "Held";
const yesNo = (value: boolean) => (value ? "Yes" : "No");

function RecordTable<Row>({
  title,
  rows,
  columns,
}: {
  title: string;
  rows: Row[];
  columns: [string, (row: Row) => ReactNode, string?][];
}) {
  if (!rows.length) return <p>{title}: none recorded.</p>;
  return (
    <PrintTable<{ row: Row; index: number }>
      caption={title}
      rows={rows.map((row, index) => ({ row, index }))}
      rowKey={({ index }) => index}
      columns={columns.map(([label, cell, width]) => ({
        id: label,
        label,
        width,
        cell: ({ row }) => cell(row),
      }))}
    />
  );
}

export default function TLScorecardReportPrint({ payload }: PrintBodyProps) {
  const data = payload as ReportData;
  const governance = data.governance;
  return (
    <>
      <ScorecardPrintHeader data={data} visual={false} />
      <PrintTable
        caption="KPI summary"
        rows={data.kpis}
        rowKey={(row) => `${row.area}:${row.metric}`}
        columns={[
          { id: "area", label: "Area", width: "16%", cell: (row) => row.area },
          { id: "metric", label: "Metric", width: "46%", cell: (row) => row.metric },
          {
            id: "value",
            label: "Value",
            numeric: true,
            width: "11%",
            cell: (row) => valueText(row.value, row.kind),
          },
          {
            id: "target",
            label: "Target",
            numeric: true,
            width: "11%",
            cell: (row) => valueText(row.target, row.kind),
          },
          { id: "status", label: "Status", width: "16%", cell: (row) => row.status },
        ]}
      />
      <ScorecardPrintCharts data={data} />
      <section>
        <h2>Governance records</h2>
        <RecordTable
          title="Open PIPs"
          rows={governance.open_pips}
          columns={[
            ["Employee", (row) => row.employee],
            ["Status", (row) => row.status],
            ["Start date", (row) => row.start_date],
            ["HR approved", (row) => yesNo(row.approved)],
            ["Shared notes", (row) => row.shared_notes || "—"],
          ]}
        />
        <RecordTable
          title="Open absences"
          rows={governance.open_absences}
          columns={[
            ["Employee", (row) => row.employee],
            ["Absence date", (row) => row.absence_date],
            ["Reason", (row) => row.reason || "—"],
          ]}
        />
        <RecordTable
          title="Pending promotion nominations"
          rows={governance.pending_promotions}
          columns={[
            ["Employee", (row) => row.employee],
            ["Nominated on", (row) => row.nominated_on],
          ]}
        />
        {governance.onboarding && (
          <RecordTable
            title="Onboarding 1-on-1s"
            rows={governance.onboarding}
            columns={[
              ["Employee", (row) => row.name],
              ["Due", (row) => row.due],
              ["Completed", (row) => row.met_on ?? "—"],
            ]}
          />
        )}
        <RecordTable
          title="EPR cycles"
          rows={governance.epr_cycles}
          columns={[
            ["Employee", (row) => row.employee, "20%"],
            ["Goal setting", (row) => stageText(row.goal_setting_on, row.goal_setting_done), "14%"],
            [
              "Mid-year",
              (row) => stageText(row.mid_year_on, row.mid_year_done, row.hbpr_mid_year),
              "15%",
            ],
            [
              "Final review",
              (row) => stageText(row.final_review_on, row.final_review_done, row.hbpr_final_review),
              "15%",
            ],
            ["Goals", (row) => row.goal_titles.join("; ") || "—", "36%"],
          ]}
        />
        <RecordTable
          title="EPR stage evidence"
          rows={governance.epr_stage_evidence}
          columns={[
            ["Employee", (row) => row.employee],
            ["Stage", (row) => row.stage],
            ["Completed on", (row) => row.completed_on || "—"],
            ["Recorded by", (row) => row.recorded_by || "—"],
            ["HBPR present", (row) => yesNo(row.hbpr_present)],
            ["Summary", (row) => row.summary || "—", "29%"],
          ]}
        />
        <RecordTable
          title="Squad Meetings and EPR participation"
          rows={data.hbpr_evidence}
          columns={[
            ["Kind", (row) => row.kind_display],
            ["Date", (row) => row.occurred_on],
            ["Status", (row) => statusText(row.status)],
            ["Recorded by", (row) => row.recorded_by],
            [
              "Summary / reason",
              (row) => (row.status === "cancelled" ? row.cancel_reason : row.shared_summary) || "—",
            ],
            ["Action items", (row) => row.action_items || "—"],
          ]}
        />
      </section>
    </>
  );
}

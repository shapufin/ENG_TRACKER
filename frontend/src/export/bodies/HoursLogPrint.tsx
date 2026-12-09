import { PrintCover } from "@/export/components/PrintCover";
import { PrintKpiStrip } from "@/export/components/PrintKpiStrip";
import { PrintNote } from "@/export/components/PrintNote";
import { PrintTable } from "@/export/components/PrintTable";
import type { PrintBodyProps } from "@/export/printBodies";
import { toneTextClass, type Tone } from "@/components/ui/tone";
import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import { cn } from "@/lib/utils";

type HoursLogPayload = {
  title: string;
  source: "overtime" | "standby" | "leave";
  viewer: string;
  generated_at: string;
  date_from: string;
  date_to: string;
  filters: { label: string; value: string }[];
  unit: "hours" | "days";
  columns: string[];
  rows: string[][];
  totals: { rows: number; total: string; approved: string; pending: string };
};

const NUMERIC = new Set(["Total Hours", "Days in range", "ID"]);
// Relative column widths: prose columns wrap in a wide cell, clock and status columns stay narrow.
const WEIGHTS: Record<string, number> = {
  Description: 3,
  Reason: 3,
  Evidence: 2,
  User: 1.4,
  Client: 1.2,
  Day: 0.9,
  "Start Time": 0.8,
  "End Time": 0.8,
  "Total Hours": 0.8,
  ID: 0.5,
  "Days in range": 0.8,
  Type: 1,
};
const STATUS_TONE: Record<string, Tone> = {
  approved: "success",
  pending: "warning",
  rejected: "danger",
  cancelled: "neutral",
};

export default function HoursLogPrint({ payload }: PrintBodyProps) {
  const data = payload as HoursLogPayload;
  const unit = data.unit;
  const weightTotal = data.columns.reduce((sum, name) => sum + (WEIGHTS[name] ?? 1), 0);
  const unitLabel = unit === "days" ? "days" : "h";
  const filters = data.filters.map(({ label, value }) => `${label}: ${value}`).join(" · ");

  return (
    <>
      <PrintCover
        title={data.title}
        subject={filters || "All records in your view"}
        period={`${formatDateDDMMYYYY(data.date_from)} to ${formatDateDDMMYYYY(data.date_to)}`}
        viewer={data.viewer}
        generatedAt={data.generated_at}
      />
      <PrintKpiStrip
        items={[
          { label: "Records", value: data.totals.rows },
          { label: `Total ${unit}`, value: data.totals.total },
          { label: `Approved ${unit}`, value: data.totals.approved, tone: "success" },
          {
            label: `Pending ${unit}`,
            value: data.totals.pending,
            tone: data.totals.pending === "0" ? "accent" : "warning",
          },
        ]}
      />
      {data.rows.length === 0 ? (
        <PrintNote title="No records">
          <p>Nothing matches this range and these filters.</p>
        </PrintNote>
      ) : (
        <PrintTable
          caption={`${data.title}: ${data.totals.rows} records, ${data.totals.total} ${unitLabel}`}
          rows={data.rows}
          rowKey={(row) => row.join("|")}
          columns={data.columns.map((name, index) => ({
            id: name,
            label: name,
            numeric: NUMERIC.has(name),
            width: `${(((WEIGHTS[name] ?? 1) / weightTotal) * 100).toFixed(2)}%`,
            cell: (row: string[]) =>
              name === "Status" ? (
                <span
                  className={cn("font-medium", toneTextClass[STATUS_TONE[row[index]] ?? "neutral"])}
                >
                  {row[index]}
                </span>
              ) : (
                row[index]
              ),
          }))}
        />
      )}
    </>
  );
}

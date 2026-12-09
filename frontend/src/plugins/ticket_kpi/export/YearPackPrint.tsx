import { PrintCover } from "@/export/components/PrintCover";
import { PrintKpiStrip } from "@/export/components/PrintKpiStrip";
import { PrintNote } from "@/export/components/PrintNote";
import { PrintSeriesFigure } from "@/export/components/PrintSeriesFigure";
import { PrintTable } from "@/export/components/PrintTable";
import type { PrintBodyProps } from "@/export/printBodies";

type Availability = "available" | "unavailable" | "excluded";
type Source = "overtime" | "standby" | "leave";

type MonthRow = { month: string } & Record<SeriesKey, number | null>;

type YearPackPayload = {
  year: number;
  subject: string;
  viewer: string;
  generated_at: string;
  coverage: string;
  scope: string;
  availability: Record<Source, Availability>;
  totals: { label: string; value: string }[];
  months: MonthRow[];
  my_records: {
    availability: Availability;
    items: { record_type: string; date: string; status: string; shared_text: string }[];
  };
  sheets: { title: string; summary: string[] }[];
};

const SERIES = [
  { key: "overtime_approved", source: "overtime", label: "OT approved", color: 1 },
  { key: "overtime_pending", source: "overtime", label: "OT pending", color: 2 },
  { key: "standby_approved", source: "standby", label: "Standby approved", color: 3 },
  { key: "standby_pending", source: "standby", label: "Standby pending", color: 4 },
  { key: "leave_approved", source: "leave", label: "Approved leave", color: 5 },
  { key: "leave_pending", source: "leave", label: "Pending leave", color: 2 },
] as const;
type SeriesKey = (typeof SERIES)[number]["key"];

const cellText = (value: number | null) => (value === null ? "N/A" : String(value));

function MonthlyChart({
  title,
  unit,
  sources,
  payload,
}: {
  title: string;
  unit: string;
  sources: readonly Source[];
  payload: YearPackPayload;
}) {
  const series = SERIES.filter(
    ({ source }) => sources.includes(source) && payload.availability[source] === "available"
  );
  if (series.length === 0) {
    return (
      <PrintNote title={title}>
        <p>Unavailable for your account</p>
      </PrintNote>
    );
  }
  const marksLeave = series.some(({ source }) => source === "leave");
  const gaps = marksLeave
    ? payload.months.filter((row) => row.leave_approved === null || row.leave_pending === null)
    : [];
  const data = payload.months.map((row) => ({
    ...row,
    label: gaps.includes(row) ? `${row.month}*` : row.month,
  }));
  return (
    <>
      <PrintSeriesFigure
        title={title}
        subtitle={`${unit} per month`}
        data={data}
        category="label"
        series={series.map(({ key, label, color }) => ({ key, label, color, bar: true }))}
      />
      <PrintTable
        caption={`${title}: values`}
        rows={data}
        rowKey={(row) => row.month}
        columns={[
          { id: "month", label: "Month", cell: (row) => row.label },
          ...series.map(({ key, label }) => ({
            id: key,
            label,
            numeric: true,
            cell: (row: (typeof data)[number]) => cellText(row[key]),
          })),
        ]}
      />
      {gaps.length > 0 && (
        <p>* Leave data unavailable: {gaps.map((row) => row.month).join(", ")}</p>
      )}
    </>
  );
}

function MyRecords({ records }: { records: YearPackPayload["my_records"] }) {
  if (records.availability === "excluded") {
    return (
      <PrintNote title="My Records">
        <p>Not part of a pack exported by another account.</p>
      </PrintNote>
    );
  }
  if (records.availability !== "available") {
    return (
      <PrintNote title="My Records">
        <p>Unavailable for your account</p>
      </PrintNote>
    );
  }
  if (records.items.length === 0) {
    return (
      <PrintNote title="My Records">
        <p>No employee-visible records</p>
      </PrintNote>
    );
  }
  return (
    <PrintTable
      caption="My Records"
      rows={records.items}
      rowKey={(row) => `${row.record_type}|${row.date}|${row.status}|${row.shared_text}`}
      columns={[
        { id: "type", label: "Type", cell: (row) => row.record_type, width: "20%" },
        { id: "date", label: "Date", cell: (row) => row.date, width: "14%" },
        { id: "status", label: "Status", cell: (row) => row.status, width: "20%" },
        { id: "text", label: "Text", cell: (row) => row.shared_text },
      ]}
    />
  );
}

export default function YearPackPrint({ payload }: PrintBodyProps) {
  const data = payload as YearPackPayload;
  const approved = data.totals.filter(({ label }) => label.startsWith("Approved"));
  return (
    <>
      <PrintCover
        title={`Personal year summary ${data.year}`}
        subject={data.subject}
        period={String(data.year)}
        viewer={data.viewer}
        generatedAt={data.generated_at}
        confidentiality={`Coverage: ${data.coverage}. ${data.scope}.`}
      />
      <PrintNote>
        <p>
          {data.coverage.startsWith("historical")
            ? "Historical report at generation time; not certified."
            : "Year to date; figures are provisional and may change."}
        </p>
      </PrintNote>
      {approved.length > 0 && (
        <PrintKpiStrip items={approved.map(({ label, value }) => ({ label, value }))} />
      )}
      <PrintTable
        caption="Year totals"
        rows={[
          ...data.totals.map(({ label, value }) => [label, value] as const),
          ["My Records", data.my_records.availability] as const,
          [
            "Sources",
            `Overtime: ${data.availability.overtime}; Standby: ${data.availability.standby}; Leave: ${data.availability.leave}`,
          ] as const,
        ]}
        rowKey={([label]) => label}
        columns={[
          { id: "label", label: "Total", cell: ([label]) => label },
          { id: "value", label: "Value", numeric: true, cell: ([, value]) => value },
        ]}
      />
      <MonthlyChart
        title="Monthly activity - hours"
        unit="Hours"
        sources={["overtime", "standby"]}
        payload={data}
      />
      <MonthlyChart title="Monthly leave days" unit="Days" sources={["leave"]} payload={data} />
      <MyRecords records={data.my_records} />
      {data.sheets.map(({ title, summary }) => (
        <PrintNote key={title} title={title}>
          {summary.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </PrintNote>
      ))}
    </>
  );
}

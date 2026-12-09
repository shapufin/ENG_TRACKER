import { PrintCover } from "@/export/components/PrintCover";
import { PrintKpiStrip } from "@/export/components/PrintKpiStrip";
import { PrintNote } from "@/export/components/PrintNote";
import { PrintSeriesFigure } from "@/export/components/PrintSeriesFigure";
import { PrintTable } from "@/export/components/PrintTable";
import type { PrintBodyProps } from "@/export/printBodies";
import { toneTextClass, type Tone } from "@/components/ui/tone";
import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import { cn } from "@/lib/utils";
import { buildTrendData } from "@/pages/hr/trendData";
import type { DetailedReport } from "@/services/reportService";

type Totals = {
  total_hours: number;
  total_entries: number;
  approved_hours: number;
  pending_count: number;
};

type HrReportPayload = {
  title: string;
  viewer: string;
  generated_at: string;
  start_date: string;
  end_date: string;
  filters: { label: string; value: string }[];
  summary: {
    overtime: Totals;
    standby: Totals;
    leave: {
      total_requests: number;
      total_days: number;
      approved_days: number;
      pending_count: number;
    };
  };
  trend: DetailedReport;
  insights: {
    overtime_increase: number | null;
    leave_utilization: number | null;
    standby_hours: number;
  };
  top_leaders: {
    id: number;
    name: string;
    rank: number;
    total_hours: number;
    team_name: string | null;
  }[];
  leave: {
    rows: {
      id: number;
      employee: string;
      type: string;
      start_date: string;
      end_date: string;
      days: number;
      status: string;
    }[];
    total: number;
    truncated: boolean;
  };
};

const STATUS_TONE: Record<string, Tone> = {
  approved: "success",
  pending: "warning",
  rejected: "danger",
  cancelled: "neutral",
};

const number = (value: number | string) =>
  Number(value).toLocaleString("en-GB", { maximumFractionDigits: 1 });

const monthLabel = (key: string) =>
  new Date(`${key}-01T00:00:00Z`).toLocaleString("en-GB", {
    month: "short",
    year: "2-digit",
    timeZone: "UTC",
  });

export default function HrReportPrint({ payload }: PrintBodyProps) {
  const data = payload as HrReportPayload;
  const { summary, insights } = data;
  const pending =
    summary.overtime.pending_count + summary.standby.pending_count + summary.leave.pending_count;
  const trend = buildTrendData(data.trend).map((point) => ({
    ...point,
    label: monthLabel(point.month),
  }));
  const filters = data.filters.map(({ label, value }) => `${label}: ${value}`).join(" · ");

  return (
    <>
      <PrintCover
        title={data.title}
        subject={filters || "All teams in your view"}
        period={`${formatDateDDMMYYYY(data.start_date)} to ${formatDateDDMMYYYY(data.end_date)}`}
        viewer={data.viewer}
        generatedAt={data.generated_at}
        confidentiality="Confidential: HR and management only."
      />
      <PrintKpiStrip
        items={[
          {
            label: "Overtime hours",
            value: number(summary.overtime.total_hours),
            delta: `${number(summary.overtime.approved_hours)} h approved`,
          },
          {
            label: "Standby hours",
            value: number(summary.standby.total_hours),
            delta: `${number(summary.standby.approved_hours)} h approved`,
          },
          {
            label: "Leave days",
            value: number(summary.leave.total_days),
            delta: `${number(summary.leave.approved_days)} days approved`,
          },
          {
            label: "Pending requests",
            value: number(pending),
            tone: pending ? "warning" : "accent",
          },
        ]}
      />

      {trend.length > 0 && (
        <PrintSeriesFigure
          title="Overtime and standby hours per month"
          subtitle="Hours, last six months to the end of the range"
          data={trend}
          category="label"
          series={[
            { key: "overtime", label: "Overtime", color: 1, bar: true },
            { key: "standby", label: "Standby", color: 2, bar: true },
          ]}
        />
      )}

      <PrintTable
        caption="Insights"
        rows={[
          {
            label: "Overtime change vs previous period",
            value:
              insights.overtime_increase === null
                ? "N/A"
                : `${number(insights.overtime_increase)} %`,
          },
          {
            label: "Vacation days used (year to date)",
            value:
              insights.leave_utilization === null
                ? "N/A"
                : `${number(insights.leave_utilization)} %`,
          },
          { label: "Approved standby hours", value: `${number(insights.standby_hours)} h` },
        ]}
        rowKey={(row) => row.label}
        columns={[
          { id: "label", label: "Measure", cell: (row) => row.label, width: "70%" },
          { id: "value", label: "Value", numeric: true, cell: (row) => row.value },
        ]}
      />

      <PrintTable
        caption="Top Managers by approved hours"
        rows={data.top_leaders}
        rowKey={(row) => row.id}
        columns={[
          { id: "rank", label: "#", numeric: true, cell: (row) => row.rank, width: "8%" },
          { id: "name", label: "Manager", cell: (row) => row.name, width: "40%" },
          { id: "team", label: "Team", cell: (row) => row.team_name || "—" },
          {
            id: "hours",
            label: "Approved hours",
            numeric: true,
            cell: (row) => number(row.total_hours),
          },
        ]}
      />

      {data.leave.rows.length > 0 && (
        <PrintTable
          caption={`Leave requests in the range (${data.leave.total})`}
          rows={data.leave.rows}
          rowKey={(row) => row.id}
          columns={[
            { id: "employee", label: "Employee", cell: (row) => row.employee, width: "24%" },
            { id: "type", label: "Type", cell: (row) => row.type, width: "14%" },
            {
              id: "period",
              label: "Period",
              width: "28%",
              cell: (row) => (
                <span className="whitespace-nowrap tabular-nums">
                  {formatDateDDMMYYYY(row.start_date)} - {formatDateDDMMYYYY(row.end_date)}
                </span>
              ),
            },
            { id: "days", label: "Days in range", numeric: true, cell: (row) => number(row.days) },
            {
              id: "status",
              label: "Status",
              cell: (row) => (
                <span
                  className={cn("font-medium", toneTextClass[STATUS_TONE[row.status] ?? "neutral"])}
                >
                  {row.status}
                </span>
              ),
            },
          ]}
        />
      )}
      {data.leave.truncated && (
        <PrintNote title="List shortened">
          <p>
            Showing the first {data.leave.rows.length} of {data.leave.total} leave requests. Narrow
            the range to see the rest.
          </p>
        </PrintNote>
      )}
    </>
  );
}

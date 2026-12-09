import { PrintCover } from "@/export/components/PrintCover";
import { PrintHorizontalBars } from "@/export/components/PrintHorizontalBars";
import { PrintKpiStrip } from "@/export/components/PrintKpiStrip";
import { PrintNote } from "@/export/components/PrintNote";
import { PrintSeriesFigure } from "@/export/components/PrintSeriesFigure";
import { PrintTable } from "@/export/components/PrintTable";
import type { PrintBodyProps } from "@/export/printBodies";

type Backlog = { count: number; hours?: number; days?: number };

type AdminDashboardPayload = {
  title: string;
  viewer: string;
  generated_at: string;
  overview: {
    headcount: { active_users: number; total_users: number; new_hires_30d: number };
    coverage_gaps: Record<string, number>;
    pending_backlog: { overtime: Backlog; standby: Backlog; leave: Backlog };
    month_hours: { overtime: number; standby: number };
    approval_aging: { buckets: string[]; overtime: number[]; standby: number[]; leave: number[] };
  };
  trends: {
    months: string[];
    hours: { overtime: number[]; standby: number[]; pending_overtime: number[] };
    leave_days: { vacation: number[]; sick: number[]; recovery_holiday: number[] };
    overtime_by_client: { name: string; hours: number; share_pct: number }[];
    team_comparison: {
      team_id: number;
      name: string;
      team_size: number;
      overtime_hours: number;
      standby_hours: number;
      leave_days: number;
      overtime_per_capita: number | null;
    }[];
  };
  people: {
    approver_sla: {
      user_id: number;
      name: string;
      decisions_30d: number;
      approval_rate_pct: number;
      avg_decision_hours: number;
    }[];
    rejections: {
      month: string;
      by_type: Record<string, number>;
      top_reasons: { reason: string; count: number }[];
    };
  };
};

const GAP_LABELS: Record<string, string> = {
  teams_without_leader: "Teams without a Line Manager",
  users_without_team: "Users without a team",
  users_without_tech: "Users without a technology",
  employees_without_tl: "Employees without a leader",
  al_tls_without_hbpr_assignment: "Line Managers without an HBPR",
};

const number = (value: number) =>
  value.toLocaleString("en-GB", { maximumFractionDigits: 1 });

const monthLabel = (key: string) =>
  new Date(`${key}-01T00:00:00Z`).toLocaleString("en-GB", {
    month: "short",
    year: "2-digit",
    timeZone: "UTC",
  });

export default function AdminDashboardPrint({ payload }: PrintBodyProps) {
  const { overview, trends, people, ...meta } = payload as AdminDashboardPayload;
  const { pending_backlog: backlog, approval_aging: aging, month_hours: month } = overview;
  const pending = backlog.overtime.count + backlog.standby.count + backlog.leave.count;

  const hours = trends.months.map((key, index) => ({
    month: monthLabel(key),
    overtime: trends.hours.overtime[index],
    standby: trends.hours.standby[index],
    pending_overtime: trends.hours.pending_overtime[index],
  }));
  const leave = trends.months.map((key, index) => ({
    month: monthLabel(key),
    vacation: trends.leave_days.vacation[index],
    sick: trends.leave_days.sick[index],
    recovery_holiday: trends.leave_days.recovery_holiday[index],
  }));
  const gaps = Object.entries(overview.coverage_gaps).filter(([, count]) => count > 0);

  return (
    <>
      <PrintCover
        title={meta.title}
        subject="Organisation-wide overview"
        period={`${monthLabel(trends.months[0])} to ${monthLabel(trends.months[trends.months.length - 1])}`}
        viewer={meta.viewer}
        generatedAt={meta.generated_at}
        confidentiality="Confidential: administrators only."
      />
      <PrintKpiStrip
        items={[
          {
            label: "Active users",
            value: number(overview.headcount.active_users),
            delta: `${number(overview.headcount.new_hires_30d)} joined in 30 days`,
          },
          { label: "Pending requests", value: number(pending), tone: pending ? "warning" : "accent" },
          { label: "Approved overtime h (month)", value: number(month.overtime) },
          { label: "Approved standby h (month)", value: number(month.standby) },
        ]}
      />

      <PrintSeriesFigure
        title="Approved and pending hours per month"
        subtitle="Hours"
        data={hours}
        category="month"
        series={[
          { key: "overtime", label: "Overtime approved", color: 1, bar: true },
          { key: "standby", label: "Standby approved", color: 2, bar: true },
          { key: "pending_overtime", label: "Overtime pending", color: 3 },
        ]}
      />
      <PrintTable
        caption="Hours per month: values"
        rows={hours}
        rowKey={(row) => row.month}
        columns={[
          { id: "month", label: "Month", cell: (row) => row.month },
          { id: "overtime", label: "Overtime approved", numeric: true, cell: (row) => number(row.overtime) },
          { id: "standby", label: "Standby approved", numeric: true, cell: (row) => number(row.standby) },
          { id: "pending", label: "Overtime pending", numeric: true, cell: (row) => number(row.pending_overtime) },
        ]}
      />

      <PrintSeriesFigure
        title="Approved leave days per month"
        subtitle="Business days"
        data={leave}
        category="month"
        series={[
          { key: "vacation", label: "Vacation", color: 1, bar: true, stack: "leave" },
          { key: "sick", label: "Sick", color: 4, bar: true, stack: "leave" },
          { key: "recovery_holiday", label: "Recovery holiday", color: 3, bar: true, stack: "leave" },
        ]}
      />

      <PrintTable
        caption="Pending requests"
        rows={[
          { label: "Overtime", count: backlog.overtime.count, size: `${number(backlog.overtime.hours ?? 0)} h` },
          { label: "Standby", count: backlog.standby.count, size: `${number(backlog.standby.hours ?? 0)} h` },
          { label: "Leave", count: backlog.leave.count, size: `${number(backlog.leave.days ?? 0)} days` },
        ]}
        rowKey={(row) => row.label}
        columns={[
          { id: "label", label: "Type", cell: (row) => row.label },
          { id: "count", label: "Requests", numeric: true, cell: (row) => row.count },
          { id: "size", label: "Volume", numeric: true, cell: (row) => row.size },
        ]}
      />
      <PrintTable
        caption="Pending approvals by age"
        rows={aging.buckets.map((bucket, index) => ({
          bucket,
          overtime: aging.overtime[index],
          standby: aging.standby[index],
          leave: aging.leave[index],
        }))}
        rowKey={(row) => row.bucket}
        columns={[
          { id: "bucket", label: "Waiting", cell: (row) => row.bucket },
          { id: "overtime", label: "Overtime", numeric: true, cell: (row) => row.overtime },
          { id: "standby", label: "Standby", numeric: true, cell: (row) => row.standby },
          { id: "leave", label: "Leave", numeric: true, cell: (row) => row.leave },
        ]}
      />

      {trends.overtime_by_client.length > 0 && (
        <PrintHorizontalBars
          title="Approved overtime by client (this month, % of hours)"
          percent
          rows={trends.overtime_by_client.map((client) => ({
            label: `${client.name} (${number(client.hours)} h)`,
            value: client.share_pct,
          }))}
        />
      )}

      <PrintTable
        caption="Teams this month"
        rows={trends.team_comparison}
        rowKey={(row) => row.team_id}
        columns={[
          { id: "name", label: "Team", cell: (row) => row.name, width: "34%" },
          { id: "size", label: "People", numeric: true, cell: (row) => row.team_size },
          { id: "ot", label: "Overtime h", numeric: true, cell: (row) => number(row.overtime_hours) },
          { id: "sb", label: "Standby h", numeric: true, cell: (row) => number(row.standby_hours) },
          { id: "leave", label: "Leave days", numeric: true, cell: (row) => number(row.leave_days) },
          {
            id: "capita",
            label: "Overtime h / person",
            numeric: true,
            cell: (row) => (row.overtime_per_capita === null ? "N/A" : number(row.overtime_per_capita)),
          },
        ]}
      />

      {people.approver_sla.length > 0 && (
        <PrintTable
          caption="Approver response, last 30 days"
          rows={people.approver_sla}
          rowKey={(row) => row.user_id}
          columns={[
            { id: "name", label: "Approver", cell: (row) => row.name, width: "40%" },
            { id: "decisions", label: "Decisions", numeric: true, cell: (row) => row.decisions_30d },
            { id: "rate", label: "Approved %", numeric: true, cell: (row) => number(row.approval_rate_pct) },
            { id: "hours", label: "Avg hours to decide", numeric: true, cell: (row) => number(row.avg_decision_hours) },
          ]}
        />
      )}

      <PrintTable
        caption={`Rejections in ${monthLabel(people.rejections.month)}`}
        rows={[
          ...Object.entries(people.rejections.by_type).map(([type, count]) => ({
            label: `${type[0].toUpperCase()}${type.slice(1)} rejected`,
            count,
          })),
          ...people.rejections.top_reasons.map(({ reason, count }) => ({
            label: `Reason: ${reason}`,
            count,
          })),
        ]}
        rowKey={(row) => row.label}
        columns={[
          { id: "label", label: "Type or reason", cell: (row) => row.label },
          { id: "count", label: "Requests", numeric: true, cell: (row) => row.count },
        ]}
      />

      {gaps.length > 0 && (
        <PrintNote title="Coverage gaps">
          {gaps.map(([key, count]) => (
            <p key={key}>
              {GAP_LABELS[key] ?? key}: {count}
            </p>
          ))}
        </PrintNote>
      )}
    </>
  );
}

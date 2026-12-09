import { PrintCover } from "@/export/components/PrintCover";
import { PrintKpiStrip } from "@/export/components/PrintKpiStrip";
import { PrintNote } from "@/export/components/PrintNote";
import { PrintSeriesFigure } from "@/export/components/PrintSeriesFigure";
import { PrintTable } from "@/export/components/PrintTable";
import type { PrintBodyProps } from "@/export/printBodies";

type AnalyticsReportPayload = {
  title: string;
  generated_at: string;
  viewer: string | null;
  generated_by: string | null;
  period: string;
  filters: { teams: string[]; statuses: string[]; categories: string[]; user_count: number };
  kpis: { leave_days: number; ot_hours: number; standby_hours: number; records: number };
  trend: { label: string; leave_days: number; ot_hours: number; standby_hours: number }[];
  breakdown: {
    user: string;
    team: string;
    ot_hours: number;
    standby_hours: number;
    leave_days: number;
    leave_count: number;
  }[];
};

const number = (value: number) => value.toLocaleString("en-GB", { maximumFractionDigits: 2 });

function describeFilters({ teams, statuses, categories, user_count }: AnalyticsReportPayload["filters"]) {
  return [
    `Teams: ${teams.length ? teams.join(", ") : "all"}`,
    `People: ${user_count ? `${user_count} selected` : "everyone"}`,
    `Statuses: ${statuses.length ? statuses.join(", ") : "pending and approved"}`,
    `Categories: ${categories.length ? categories.join(", ") : "leave, overtime, standby"}`,
  ].join(" | ");
}

export default function AnalyticsReportPrint({ payload }: PrintBodyProps) {
  const data = payload as AnalyticsReportPayload;
  const { kpis } = data;
  const wants = (category: string) =>
    data.filters.categories.length === 0 || data.filters.categories.includes(category);
  return (
    <>
      <PrintCover
        title={data.title}
        subject={describeFilters(data.filters)}
        period={data.period}
        viewer={data.viewer ?? undefined}
        generatedBy={data.generated_by ?? undefined}
        generatedAt={data.generated_at}
      />
      <PrintKpiStrip
        items={[
          { label: "Leave days", value: number(kpis.leave_days) },
          { label: "Overtime hours", value: number(kpis.ot_hours) },
          { label: "Standby hours", value: number(kpis.standby_hours) },
          { label: "Records", value: number(kpis.records) },
        ]}
      />

      {kpis.records === 0 ? (
        <PrintNote>
          <p>No records match these filters.</p>
        </PrintNote>
      ) : (
        <>
          {(wants("overtime") || wants("standby")) && (
            <PrintSeriesFigure
              title="Overtime and standby hours"
              subtitle="Hours per period"
              data={data.trend}
              category="label"
              series={[
                ...(wants("overtime")
                  ? [{ key: "ot_hours", label: "Overtime", color: 1, bar: true }]
                  : []),
                ...(wants("standby")
                  ? [{ key: "standby_hours", label: "Standby", color: 2, bar: true }]
                  : []),
              ]}
            />
          )}
          {wants("leave") && (
            <PrintSeriesFigure
              title="Leave days"
              subtitle="Business days per period"
              data={data.trend}
              category="label"
              series={[{ key: "leave_days", label: "Leave days", color: 3, bar: true }]}
            />
          )}
          <PrintTable
            caption="Breakdown by person"
            rows={data.breakdown}
            rowKey={(row) => `${row.user}|${row.team}`}
            columns={[
              { id: "user", label: "Person", cell: (row) => row.user, width: "28%" },
              { id: "team", label: "Team", cell: (row) => row.team, width: "22%" },
              { id: "ot", label: "Overtime h", numeric: true, cell: (row) => number(row.ot_hours) },
              { id: "sb", label: "Standby h", numeric: true, cell: (row) => number(row.standby_hours) },
              { id: "leave", label: "Leave days", numeric: true, cell: (row) => number(row.leave_days) },
              { id: "count", label: "Leave requests", numeric: true, cell: (row) => row.leave_count },
            ]}
          />
        </>
      )}
    </>
  );
}

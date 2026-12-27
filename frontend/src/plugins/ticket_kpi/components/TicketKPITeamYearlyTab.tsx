import React, { useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DataTable } from "@/components/ui/DataTable";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { AppColumnDef } from "@/components/ui/tableTypes";
import { TeamPerformanceKpis, TeamSlaStandings } from "./TeamPerformanceSummary";
import { KPITrendChart } from "./KPITrendChart";
import { FieldsPopulatedBadges } from "./FieldsPopulatedBadges";
import { formatHours, formatPct } from "./previewTable";
import type { YearlyMemberRow, YearlySummary } from "../pages/hooks/useTicketKPITeamPage";

interface TicketKPITeamYearlyTabProps {
  yearlySummary: YearlySummary | undefined;
  yearlyStats: {
    total: number;
    members: number;
    avgRes: number | null;
    sla: number | null;
  };
  yearlyTrendChartData: Array<{ month: string; tickets: number; avgHours: number | null }>;
  loading: boolean;
  onMemberClick?: (member: YearlyMemberRow) => void;
}

const sum = (rows: YearlyMemberRow[], key: "closed_tickets" | "sla_breached_count") =>
  rows.reduce((total, row) => total + (row[key] ?? 0), 0);

export const TicketKPITeamYearlyTab: React.FC<TicketKPITeamYearlyTabProps> = ({
  yearlySummary,
  yearlyStats,
  yearlyTrendChartData,
  loading,
  onMemberClick,
}) => {
  const columns = useMemo<AppColumnDef<YearlyMemberRow>[]>(
    () => [
      { accessorKey: "name", header: "Name" },
      {
        accessorKey: "total_tickets",
        header: "Total Tickets",
        cell: ({ row }) => <span className="tabular-nums">{row.original.total_tickets}</span>,
      },
      {
        accessorKey: "months_with_data",
        header: "Months",
        cell: ({ row }) => (
          <span className="tabular-nums">{row.original.months_with_data ?? 0}</span>
        ),
      },
      {
        accessorKey: "avg_resolution_hours",
        header: "Avg Resolution",
        cell: ({ row }) => (
          <span className="tabular-nums">{formatHours(row.original.avg_resolution_hours)}</span>
        ),
      },
      {
        accessorKey: "sla_compliance_pct",
        header: "SLA %",
        cell: ({ row }) => (
          <span className="tabular-nums">{formatPct(row.original.sla_compliance_pct)}</span>
        ),
      },
      {
        id: "fields_populated",
        header: "Fields",
        cell: ({ row }) => <FieldsPopulatedBadges fields={row.original.fields_populated} max={5} />,
      },
      ...(onMemberClick
        ? [
            {
              id: "profile",
              header: "Profile",
              enableSorting: false,
              enableHiding: false,
              cell: ({ row }) => (
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`View profile for ${row.original.name}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    onMemberClick(row.original);
                  }}
                >
                  View profile
                </Button>
              ),
            } satisfies AppColumnDef<YearlyMemberRow>,
          ]
        : []),
    ],
    [onMemberClick]
  );

  const members = yearlySummary?.per_user_summary ?? [];

  if (loading && !yearlySummary) {
    return (
      <div className="space-y-6" aria-busy="true">
        <span className="sr-only">Loading yearly summary...</span>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="bg-muted/40 h-28 animate-pulse rounded-lg border" />
          ))}
        </div>
        <div className="bg-muted/40 h-80 animate-pulse rounded-lg border" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <TeamPerformanceKpis
        stats={yearlyStats}
        period="year"
        memberCount={yearlySummary?.team_size}
        closed={members.length ? sum(members, "closed_tickets") : undefined}
        breached={members.length ? sum(members, "sla_breached_count") : undefined}
        p50={yearlySummary?.p50_resolution_hours}
        p90={yearlySummary?.p90_resolution_hours}
      />
      <div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <KPITrendChart
          title="Monthly Trend"
          data={yearlyTrendChartData}
          gradientId="yearlyTeamGrad"
          showValues
        />
        <TeamSlaStandings members={members} onMemberClick={onMemberClick} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Per-Member Yearly Summary</CardTitle>
        </CardHeader>
        <CardContent className={members.length ? "px-0 pb-0" : undefined}>
          {members.length === 0 ? (
            <p className="text-muted-foreground text-sm">No member data for this year.</p>
          ) : (
            <DataTable
              columns={columns}
              data={members}
              searchColumn="name"
              searchPlaceholder="Search member..."
              pageSize={10}
              embedded
              onRowClick={onMemberClick}
              mobileCard={{
                title: "name",
                hero: "total_tickets",
                meta: [
                  "months_with_data",
                  "avg_resolution_hours",
                  "sla_compliance_pct",
                  "fields_populated",
                ],
              }}
              emptyMessage="No member data for this year."
            />
          )}
        </CardContent>
      </Card>

      {yearlySummary && yearlySummary.monthly_breakdown.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Monthly Breakdown</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2">
              {yearlySummary.monthly_breakdown.map((m) => (
                <Badge key={m.month} variant="outline" className="gap-1.5 py-1.5">
                  <span className="font-medium">{m.month}</span>
                  <span className="text-muted-foreground">·</span>
                  <span className="tabular-nums">{m.total_tickets} tickets</span>
                  {m.avg_resolution_hours != null && (
                    <>
                      <span className="text-muted-foreground">·</span>
                      <span className="tabular-nums">{m.avg_resolution_hours}h</span>
                    </>
                  )}
                </Badge>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
};

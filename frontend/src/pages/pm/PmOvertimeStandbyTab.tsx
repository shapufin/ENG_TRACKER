import React, { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Download, Lock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { KpiStrip } from "@/components/ui/KpiStrip";
import {
  TABLE_BODY_CELL_CLASS,
  TABLE_BODY_DIVIDER_CLASS,
  TABLE_HEAD_CELL_CLASS,
  TABLE_HEAD_ROW_CLASS,
  TABLE_ROW_HOVER_CLASS,
} from "@/components/ui/tableStyles";
import { csvCell } from "@/lib/csvSafe";
import { getInitials, triggerCsvDownload } from "@/lib/pmLeaveUtils";
import { cn } from "@/lib/utils";
import {
  pmWorkspaceService,
  type PmOvertimeStandbyMemberRollup,
} from "@/services/pmWorkspaceService";
import { PmOvertimeStandbyDrawer } from "./PmOvertimeStandbyDrawer";

interface PmOvertimeStandbyTabProps {
  managerId: number;
  managerName: string;
  initialMonthKey: string;
}

function shiftMonthKey(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, 1)));
}

export const PmOvertimeStandbyTab: React.FC<PmOvertimeStandbyTabProps> = ({
  managerId,
  managerName,
  initialMonthKey,
}) => {
  const [monthKey, setMonthKey] = useState(initialMonthKey);
  const [carriedOnly, setCarriedOnly] = useState(false);
  const [selectedMember, setSelectedMember] = useState<PmOvertimeStandbyMemberRollup | null>(null);

  const query = useQuery({
    queryKey: ["pm", "workspace", "line-managers", managerId, "overtime-standby", monthKey],
    queryFn: () => pmWorkspaceService.getLineManagerOvertimeStandby(managerId, monthKey),
  });

  const data = query.data;
  const maxOt = useMemo(
    () => Math.max(1, ...(data?.members ?? []).map((m) => m.overtime_hours)),
    [data]
  );
  const maxSb = useMemo(
    () => Math.max(1, ...(data?.members ?? []).map((m) => m.standby_hours)),
    [data]
  );

  const rows = useMemo(() => {
    const list = data?.members ?? [];
    if (carriedOnly) return list.filter((m) => m.carried_count > 0);
    return list;
  }, [carriedOnly, data]);

  const handleExportCsv = () => {
    if (!data) return;
    const header = [
      "Category",
      "Employee",
      "Work Date",
      "Payroll Month",
      "Carried From",
      "Start",
      "End",
      "Hours",
      "Status",
      "Clients",
    ].map(csvCell);
    const body = data.entries.map((entry) =>
      [
        entry.category,
        entry.user_name,
        entry.work_date,
        entry.payroll_month,
        entry.carried_over_from_month ?? "",
        entry.start_time ?? "",
        entry.end_time ?? "",
        entry.hours.toFixed(2),
        entry.status,
        entry.clients.join("; "),
      ].map(csvCell)
    );
    const csv = [header.join(","), ...body.map((r) => r.join(","))].join("\n");
    const slug = managerName.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    triggerCsvDownload(`pm-ot-standby-${slug}-${monthKey}.csv`, csv);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="border-border bg-card inline-flex items-center rounded-lg border">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 rounded-r-none"
              aria-label="Previous month"
              onClick={() => setMonthKey((prev) => shiftMonthKey(prev, -1))}
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </Button>
            <span className="text-foreground min-w-[140px] px-2 text-center font-mono text-xs font-medium tabular-nums">
              {formatMonthLabel(monthKey)}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 rounded-l-none"
              aria-label="Next month"
              onClick={() => setMonthKey((prev) => shiftMonthKey(prev, 1))}
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>

          {data && (
            <Badge
              variant={data.period_status === "closed" ? "secondary" : "outline"}
              className="capitalize"
            >
              {data.period_status === "closed" ? "Closed" : "Open"}
            </Badge>
          )}
          <span className="text-muted-foreground inline-flex items-center gap-1 text-xs">
            <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Read-only · Approvals stay with team leadership
          </span>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          className="gap-1.5"
          disabled={!data || data.entries.length === 0}
          onClick={handleExportCsv}
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          Export CSV
        </Button>
      </div>

      {query.isLoading ? (
        <div className="space-y-3" aria-busy="true">
          <div className="bg-muted h-20 animate-pulse rounded-xl" />
          <div className="bg-muted h-48 animate-pulse rounded-xl" />
        </div>
      ) : query.isError ? (
        <ErrorCard
          title="Could not load Overtime & Standby"
          message="Please retry to load read-only team hours."
          onRetry={() => void query.refetch()}
        />
      ) : data ? (
        <>
          <KpiStrip
            ariaLabel="Team overtime and standby summary metrics"
            items={[
              {
                id: "overtime",
                label: "Overtime hours",
                value: `${data.summary.overtime_hours.toFixed(1)}h`,
                subtext: `${data.summary.overtime_count} entr${data.summary.overtime_count === 1 ? "y" : "ies"}`,
              },
              {
                id: "standby",
                label: "Standby coverage",
                value: `${data.summary.standby_hours.toFixed(1)}h`,
                subtext: `${data.summary.standby_shifts} shift${data.summary.standby_shifts === 1 ? "" : "s"}`,
              },
              {
                id: "carried",
                label: "Carried from prior month",
                value: String(data.summary.carried_count),
                subtext: carriedOnly ? "Showing carried only — click to clear" : "Click to filter",
                active: carriedOnly,
                onClick: () => setCarriedOnly((prev) => !prev),
              },
            ]}
          />

          <section
            aria-label="Team Overtime and Standby summary"
            className="border-border bg-card overflow-hidden rounded-xl border shadow-xs"
          >
            {rows.length === 0 ? (
              <p className="text-muted-foreground p-8 text-center text-sm">
                {carriedOnly
                  ? "No carried-over entries in this month."
                  : "No team members or logged entries for this month."}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className={TABLE_HEAD_ROW_CLASS}>
                      <th className={TABLE_HEAD_CELL_CLASS}>Employee</th>
                      <th className={TABLE_HEAD_CELL_CLASS}>Overtime</th>
                      <th className={TABLE_HEAD_CELL_CLASS}>Standby</th>
                      <th className={cn(TABLE_HEAD_CELL_CLASS, "text-right")}>Rollover</th>
                      <th className={cn(TABLE_HEAD_CELL_CLASS, "text-right")}>Actions</th>
                    </tr>
                  </thead>
                  <tbody className={TABLE_BODY_DIVIDER_CLASS}>
                    {rows.map((member) => (
                      <tr key={member.user_id} className={TABLE_ROW_HOVER_CLASS}>
                        <td className={TABLE_BODY_CELL_CLASS}>
                          <div className="flex items-center gap-2.5">
                            <span
                              aria-hidden="true"
                              className="bg-muted text-foreground flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                            >
                              {getInitials(member.user_name)}
                            </span>
                            <div className="min-w-0">
                              <p className="text-foreground truncate font-medium">
                                {member.user_name}
                              </p>
                              <p className="text-muted-foreground truncate text-xs">
                                {[member.team_name, member.seniority].filter(Boolean).join(" · ") ||
                                  "Team member"}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className={TABLE_BODY_CELL_CLASS}>
                          <div className="flex items-center gap-2.5">
                            <div
                              aria-hidden="true"
                              className="bg-muted h-1 w-20 overflow-hidden rounded-full"
                            >
                              <div
                                className="bg-primary h-full rounded-full"
                                style={{
                                  width: `${Math.min(100, (member.overtime_hours / maxOt) * 100)}%`,
                                }}
                              />
                            </div>
                            <span className="text-foreground font-mono text-xs tabular-nums">
                              {member.overtime_hours.toFixed(1)}h
                            </span>
                          </div>
                        </td>
                        <td className={TABLE_BODY_CELL_CLASS}>
                          <div className="flex items-center gap-2.5">
                            <div
                              aria-hidden="true"
                              className="bg-muted h-1 w-20 overflow-hidden rounded-full"
                            >
                              <div
                                className="bg-foreground/70 h-full rounded-full"
                                style={{
                                  width: `${Math.min(100, (member.standby_hours / maxSb) * 100)}%`,
                                }}
                              />
                            </div>
                            <span className="text-foreground font-mono text-xs tabular-nums">
                              {member.standby_hours.toFixed(1)}h
                            </span>
                          </div>
                        </td>
                        <td className={cn(TABLE_BODY_CELL_CLASS, "text-right")}>
                          {member.carried_count > 0 ? (
                            <Badge variant="secondary" className="font-mono text-xs tabular-nums">
                              {member.carried_count} carried
                            </Badge>
                          ) : (
                            <span className="text-muted-foreground font-mono text-xs tabular-nums">
                              0
                            </span>
                          )}
                        </td>
                        <td className={cn(TABLE_BODY_CELL_CLASS, "text-right")}>
                          <button
                            type="button"
                            onClick={() => setSelectedMember(member)}
                            className="text-primary inline-flex items-center gap-0.5 text-xs font-medium hover:underline"
                          >
                            View
                            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <PmOvertimeStandbyDrawer
            member={selectedMember}
            month={monthKey}
            entries={data.entries}
            open={selectedMember !== null}
            onOpenChange={(open) => {
              if (!open) setSelectedMember(null);
            }}
          />
        </>
      ) : null}
    </div>
  );
};

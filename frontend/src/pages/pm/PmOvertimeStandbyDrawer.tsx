import React, { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, Lock } from "lucide-react";
import { toast } from "sonner";
import { exportErrorMessage } from "@/lib/download";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DetailDrawerHero, DetailDrawerMetricCard } from "@/components/ui/DetailDrawer";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SegmentedSwitch } from "@/components/ui/SegmentedSwitch";
import { StatusBadge } from "@/components/ui/StatusBadge";
import {
  buildPmHoursCsv,
  filterPmHoursExportEntries,
  getInitials,
  triggerBlobDownload,
  triggerCsvDownload,
} from "@/lib/pmLeaveUtils";
import { pmMetricsService } from "@/services/pmMetricsService";
import { pmWorkspaceService } from "@/services/pmWorkspaceService";
import type {
  PmOvertimeStandbyEntry,
  PmOvertimeStandbyMemberRollup,
} from "@/services/pmWorkspaceService";
import { PmEmployeeDrawer } from "./PmEmployeeDrawer";

type EntryFilter = "all" | "overtime" | "standby" | "carried";

interface PmOvertimeStandbyDrawerProps {
  managerId: number;
  member: PmOvertimeStandbyMemberRollup | null;
  month: string;
  today: string;
  entries: PmOvertimeStandbyEntry[];
  isOpenMonth: boolean;
  open: boolean;
  onCloseAutoFocus: (event: Event) => void;
  onOpenChange: (open: boolean) => void;
}

export const PmOvertimeStandbyDrawer: React.FC<PmOvertimeStandbyDrawerProps> = ({
  managerId,
  member,
  month,
  today,
  entries,
  isOpenMonth,
  open,
  onCloseAutoFocus,
  onOpenChange,
}) => {
  const [filter, setFilter] = useState<EntryFilter>("all");
  const [isExporting, setIsExporting] = useState(false);

  const entriesByFilter = useMemo(() => {
    const memberEntries = member ? entries.filter((entry) => entry.user_id === member.user_id) : [];
    return {
      all: memberEntries,
      overtime: memberEntries.filter((entry) => entry.category === "overtime"),
      standby: memberEntries.filter((entry) => entry.category === "standby"),
      carried: filterPmHoursExportEntries(memberEntries, true),
    };
  }, [entries, member]);
  const filtered = entriesByFilter[filter];

  const bandsQuery = useQuery({
    queryKey: ["pm", "overtime-bands", managerId, month],
    queryFn: () => pmMetricsService.getOvertimeBands(managerId, month),
    // The screen itself says when this optional source is unavailable.
    meta: { silentError: true },
    enabled: open && member !== null,
  });
  const memberBands = bandsQuery.data?.members.find((row) => row.user_id === member?.user_id);

  const roster = useQuery({
    queryKey: ["pm", "workspace", "line-managers", managerId, "team"],
    queryFn: () => pmWorkspaceService.getLineManagerTeam(managerId),
    enabled: open && member !== null,
  });
  const profileMember = roster.data?.results.find((item) => item.id === member?.user_id);

  const exportWorkbook = async () => {
    if (!member || isExporting) return;
    setIsExporting(true);
    try {
      const workbook = await pmWorkspaceService.downloadLineManagerOvertimeStandbyWorkbook(
        managerId,
        month,
        member.user_id
      );
      triggerBlobDownload(
        `pm-ot-standby-employee-${member.user_id}-${month}${isOpenMonth ? "-provisional" : ""}.xlsx`,
        workbook
      );
    } catch (error) {
      toast.error(
        exportErrorMessage(error, "Could not export this employee's hours workbook. Please retry.")
      );
    } finally {
      setIsExporting(false);
    }
  };

  const exportEmployeeCsv = () => {
    if (!member || filtered.length === 0) return;
    triggerCsvDownload(
      `pm-ot-standby-employee-${member.user_id}-${month}${isOpenMonth ? "-provisional" : ""}.csv`,
      buildPmHoursCsv(filtered, isOpenMonth)
    );
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) setFilter("all");
        onOpenChange(nextOpen);
      }}
    >
      <DialogContent side="right" size="panel-lg" onCloseAutoFocus={onCloseAutoFocus}>
        {member && (
          <>
            <DialogHeader className="border-border border-b pb-4 text-left">
              <DetailDrawerHero
                name={member.user_name}
                avatarText={getInitials(member.user_name)}
                subtitle={[member.team_name, member.seniority, `Payroll ${month}`]
                  .filter(Boolean)
                  .join(" · ")}
              />
              <DialogTitle className="sr-only">{member.user_name}</DialogTitle>
              <DialogDescription className="sr-only">
                Read-only overtime and standby ledger for {month}
              </DialogDescription>
            </DialogHeader>

            <DialogBody className="space-y-5">
              <div className="grid grid-cols-3 gap-2.5">
                <DetailDrawerMetricCard
                  label="Approved overtime"
                  value={`${member.approved_overtime_hours.toFixed(1)}h`}
                  helper={`${member.pending_overtime_hours.toFixed(1)}h pending`}
                />
                <DetailDrawerMetricCard
                  label="Approved standby"
                  value={`${member.approved_standby_hours.toFixed(1)}h`}
                  helper={`${member.pending_standby_hours.toFixed(1)}h pending`}
                />
                <DetailDrawerMetricCard
                  label="Carried"
                  value={String(member.carried_count)}
                  helper="from prior month"
                />
              </div>

              <div className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                <span className="font-medium">Approved overtime split</span>
                {bandsQuery.isLoading ? (
                  <span>Loading split…</span>
                ) : bandsQuery.isError ? (
                  <span className="inline-flex items-center gap-1.5">
                    Split unavailable
                    <Button
                      type="button"
                      variant="ghost"
                      size="control-xs"
                      onClick={() => void bandsQuery.refetch()}
                    >
                      Retry
                    </Button>
                  </span>
                ) : bandsQuery.data?.available === false ? (
                  <span>{bandsQuery.data.reason ?? "Split unavailable"}</span>
                ) : memberBands ? (
                  <span className="font-mono tabular-nums">
                    Day {memberBands.day.toFixed(1)}h · Evening {memberBands.evening.toFixed(1)}h ·
                    Night {memberBands.night.toFixed(1)}h · Sunday/holiday{" "}
                    {memberBands.weekend_holiday.toFixed(1)}h
                    {memberBands.untimed > 0 &&
                      ` · No times recorded ${memberBands.untimed.toFixed(1)}h`}
                  </span>
                ) : bandsQuery.data?.available ? (
                  <span>No approved overtime this month</span>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <SegmentedSwitch<EntryFilter>
                  ariaLabel="Filter employee entries"
                  size="xs"
                  tone="ink"
                  value={filter}
                  onChange={setFilter}
                  options={[
                    { value: "all", label: `All (${entriesByFilter.all.length})` },
                    { value: "overtime", label: `Overtime (${entriesByFilter.overtime.length})` },
                    { value: "standby", label: `Standby (${entriesByFilter.standby.length})` },
                    { value: "carried", label: `Carried (${entriesByFilter.carried.length})` },
                  ]}
                />
                <span className="text-muted-foreground inline-flex items-center gap-1 text-xs">
                  <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
                  Read-only
                </span>
              </div>

              {filtered.length === 0 ? (
                <p className="border-border text-muted-foreground rounded-lg border border-dashed p-6 text-center text-xs">
                  No entries match this filter for {month}.
                </p>
              ) : (
                <ul className="divide-border border-border divide-y rounded-lg border">
                  {filtered.map((entry) => (
                    <li
                      key={`${entry.category}-${entry.id}`}
                      className="flex flex-col gap-1.5 p-3 text-xs sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-foreground font-mono font-medium tabular-nums">
                            {entry.work_date}
                          </span>
                          <Badge variant="outline" className="text-xs font-medium capitalize">
                            {entry.category}
                          </Badge>
                          {entry.carried_over_from_month && (
                            <Badge variant="secondary" className="font-mono text-xs">
                              Carried from {entry.carried_over_from_month}
                            </Badge>
                          )}
                        </div>
                        <p className="text-muted-foreground truncate">
                          {[
                            entry.start_time && entry.end_time
                              ? `${entry.start_time}–${entry.end_time}`
                              : null,
                            entry.clients.length > 0 ? entry.clients.join(", ") : null,
                            `Paid in ${entry.payroll_month}`,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2.5 sm:justify-end">
                        <span className="text-foreground font-mono font-semibold tabular-nums">
                          {entry.hours.toFixed(1)}h
                        </span>
                        <StatusBadge
                          variant={entry.status}
                          label={
                            entry.status === "approved"
                              ? "Approved"
                              : entry.status === "rejected"
                                ? "Rejected"
                                : "Pending"
                          }
                          isCompact
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </DialogBody>
            <DialogFooter className="flex-wrap items-center">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5"
                disabled={filtered.length === 0}
                onClick={exportEmployeeCsv}
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Export employee CSV
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5"
                disabled={isExporting}
                onClick={exportWorkbook}
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                {isExporting ? "Preparing workbook…" : "Export employee workbook (.xlsx)"}
              </Button>
              {profileMember && (
                <PmEmployeeDrawer
                  member={profileMember}
                  today={today}
                  triggerLabel="Open full profile"
                />
              )}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};

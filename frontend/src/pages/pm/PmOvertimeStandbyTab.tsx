import React, { useId, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { exportErrorMessage } from "@/lib/download";
import { ChevronLeft, ChevronRight, Download, FileSpreadsheet, Lock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { InfoCallout } from "@/components/ui/InfoCallout";
import { Input } from "@/components/ui/input";
import { KpiStrip } from "@/components/ui/KpiStrip";
import { SearchField } from "@/components/ui/SearchField";
import { SegmentedSwitch } from "@/components/ui/SegmentedSwitch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  TABLE_BODY_CELL_CLASS,
  TABLE_BODY_DIVIDER_CLASS,
  TABLE_HEAD_CELL_CLASS,
  TABLE_HEAD_ROW_CLASS,
  TABLE_ROW_HOVER_CLASS,
} from "@/components/ui/tableStyles";
import { toneFillClass } from "@/components/ui/tone";
import {
  buildPmHoursCsv,
  buildPmHoursSummaryCsv,
  filterPmHoursExportEntries,
  getInitials,
  triggerBlobDownload,
  triggerCsvDownload,
} from "@/lib/pmLeaveUtils";
import { cn } from "@/lib/utils";
import { pmMetricsService } from "@/services/pmMetricsService";
import {
  pmWorkspaceService,
  type PmOvertimeStandbyEntry,
  type PmOvertimeStandbyMemberRollup,
} from "@/services/pmWorkspaceService";
import { SegmentedBar } from "@/components/ui/progress";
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

const categoryOptions = [
  { value: "all", label: "All" },
  { value: "overtime", label: "Overtime" },
  { value: "standby", label: "Standby" },
] as const;

type CategoryFilter = (typeof categoryOptions)[number]["value"];
const MIN_MONTH = "2000-01";
const MAX_MONTH = "2100-12";

function sumMemberEntries(entries: PmOvertimeStandbyEntry[]) {
  const total = {
    approved_overtime_hours: 0,
    pending_overtime_hours: 0,
    overtime_count: 0,
    approved_standby_hours: 0,
    pending_standby_hours: 0,
    standby_shifts: 0,
    carried_count: 0,
    pending_count: 0,
  };
  for (const entry of entries) {
    if (entry.status === "rejected") continue;
    if (entry.category === "overtime") {
      if (entry.status === "approved") total.approved_overtime_hours += entry.hours;
      else total.pending_overtime_hours += entry.hours;
      total.overtime_count += 1;
    } else {
      if (entry.status === "approved") total.approved_standby_hours += entry.hours;
      else total.pending_standby_hours += entry.hours;
      total.standby_shifts += 1;
    }
    if (entry.carried_over_from_month) total.carried_count++;
    if (entry.status === "pending") total.pending_count++;
  }
  return total;
}

const PendingHours: React.FC<{ hours: number }> = ({ hours }) =>
  hours > 0 ? (
    <span className="text-muted-foreground font-mono text-xs whitespace-nowrap tabular-nums">
      +{hours.toFixed(1)}h pending
    </span>
  ) : null;

function exportSlug(name: string) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export const PmOvertimeStandbyTab: React.FC<PmOvertimeStandbyTabProps> = ({
  managerId,
  managerName,
  initialMonthKey,
}) => {
  const previousMonthKey = shiftMonthKey(initialMonthKey, -1);
  const candidateMonthKey = previousMonthKey >= MIN_MONTH ? previousMonthKey : initialMonthKey;
  const [pickedMonth, setPickedMonth] = useState<string | null>(null);
  const [monthDraftOverride, setMonthDraftOverride] = useState<string | null>(null);
  const [isWorkbookExporting, setIsWorkbookExporting] = useState(false);
  const [carriedOnly, setCarriedOnly] = useState(false);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [clientFilter, setClientFilter] = useState("all");
  const [selectedMember, setSelectedMember] = useState<PmOvertimeStandbyMemberRollup | null>(null);
  const drawerTrigger = useRef<HTMLButtonElement>(null);
  const searchId = useId();

  // Default to the latest closed month: the previous month when it is closed,
  // otherwise the current month. A manual pick is never overridden.
  const candidateQuery = useQuery({
    queryKey: [
      "pm",
      "workspace",
      "line-managers",
      managerId,
      "overtime-standby",
      candidateMonthKey,
    ],
    queryFn: () => pmWorkspaceService.getLineManagerOvertimeStandby(managerId, candidateMonthKey),
    enabled: pickedMonth === null,
  });
  const monthKey =
    pickedMonth ??
    (candidateQuery.data?.period_status === "closed" || !candidateQuery.isSuccess
      ? candidateMonthKey
      : initialMonthKey);
  const monthDraft = monthDraftOverride ?? monthKey;
  const query = useQuery({
    queryKey: ["pm", "workspace", "line-managers", managerId, "overtime-standby", monthKey],
    queryFn: () => pmWorkspaceService.getLineManagerOvertimeStandby(managerId, monthKey),
  });

  const data = query.data;
  const showLatestClosedNote =
    pickedMonth === null &&
    candidateMonthKey !== initialMonthKey &&
    monthKey === candidateMonthKey &&
    data?.month === candidateMonthKey &&
    data.period_status === "closed";

  const bandsQuery = useQuery({
    queryKey: ["pm", "overtime-bands", managerId, monthKey],
    queryFn: () => pmMetricsService.getOvertimeBands(managerId, monthKey),
    // The screen itself says when this optional source is unavailable.
    meta: { silentError: true },
    enabled: !query.isLoading && data?.month === monthKey,
  });
  const searchTerm = search.trim().toLowerCase();
  const selectedClient = clientFilter === "all" ? "" : clientFilter.slice("client:".length);
  const hasTableFilters = Boolean(searchTerm || selectedClient || category !== "all");
  const isFiltered = hasTableFilters || carriedOnly;
  const clients = useMemo(() => {
    const names = new Set([
      ...(data?.members.flatMap((member) => member.clients) ?? []),
      ...(data?.entries.flatMap((entry) => entry.clients) ?? []),
    ]);
    if (selectedClient) names.add(selectedClient);
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [data, selectedClient]);

  const { rows, exportEntries } = useMemo(() => {
    const members = data?.members ?? [];
    const matchingMemberIds = new Set(
      members
        .filter((member) =>
          [member.user_name, member.team_name, member.seniority]
            .filter(Boolean)
            .join(" ")
            .toLowerCase()
            .includes(searchTerm)
        )
        .map((member) => member.user_id)
    );
    const exportEntries = filterPmHoursExportEntries(data?.entries ?? [], carriedOnly).filter(
      (entry) =>
        (category === "all" || entry.category === category) &&
        (!selectedClient || entry.clients.includes(selectedClient)) &&
        (!searchTerm ||
          matchingMemberIds.has(entry.user_id) ||
          entry.clients.some((client) => client.toLowerCase().includes(searchTerm)))
    );
    const entriesByMemberId = new Map<number, PmOvertimeStandbyEntry[]>();
    for (const entry of exportEntries) {
      const entries = entriesByMemberId.get(entry.user_id);
      if (entries) entries.push(entry);
      else entriesByMemberId.set(entry.user_id, [entry]);
    }

    const allowMembersWithoutEntries = category === "all" && !selectedClient && !carriedOnly;
    const rows = members.flatMap((member) => {
      const entries = entriesByMemberId.get(member.user_id) ?? [];
      if (
        entries.length === 0 &&
        !(allowMembersWithoutEntries && matchingMemberIds.has(member.user_id))
      ) {
        return [];
      }
      return [{ member, entries, totals: isFiltered ? sumMemberEntries(entries) : member }];
    });
    return { rows, exportEntries };
  }, [carriedOnly, category, data, isFiltered, searchTerm, selectedClient]);

  const maxOt = Math.max(1, ...rows.map(({ totals }) => totals.approved_overtime_hours));
  const maxSb = Math.max(1, ...rows.map(({ totals }) => totals.approved_standby_hours));
  const isOpenMonth = data?.period_status !== "closed";
  const fileSuffix = isOpenMonth ? "-provisional" : "";
  const exportReady = data?.month === monthKey && !query.isError;
  const exportCsv = (slug: string, entries: PmOvertimeStandbyEntry[]) => {
    if (!exportReady || entries.length === 0) return;
    triggerCsvDownload(
      `pm-ot-standby-${slug}-${monthKey}${fileSuffix}.csv`,
      buildPmHoursCsv(entries, isOpenMonth)
    );
  };
  const exportSummaryCsv = () => {
    if (!exportReady || rows.length === 0) return;
    triggerCsvDownload(
      `pm-ot-standby-team-summary-${managerId}-${monthKey}${fileSuffix}.csv`,
      buildPmHoursSummaryCsv(rows, isOpenMonth)
    );
  };
  const exportMemberWorkbook = async (member: PmOvertimeStandbyMemberRollup) => {
    if (!exportReady) return;
    try {
      const workbook = await pmWorkspaceService.downloadLineManagerOvertimeStandbyWorkbook(
        managerId,
        monthKey,
        member.user_id
      );
      const name = exportSlug(member.user_name) || "employee";
      triggerBlobDownload(
        `pm-ot-standby-${name}-${member.user_id}-${monthKey}${fileSuffix}.xlsx`,
        workbook
      );
    } catch (error) {
      toast.error(
        exportErrorMessage(error, "Could not export the employee workbook. Please retry.")
      );
    }
  };
  const exportWorkbook = async () => {
    if (!exportReady || isWorkbookExporting) return;
    setIsWorkbookExporting(true);
    try {
      const workbook = await pmWorkspaceService.downloadLineManagerOvertimeStandbyWorkbook(
        managerId,
        monthKey
      );
      triggerBlobDownload(
        `pm-ot-standby-manager-${managerId}-${monthKey}${fileSuffix}.xlsx`,
        workbook
      );
    } catch (error) {
      toast.error(
        exportErrorMessage(error, "Could not export the team hours workbook. Please retry.")
      );
    } finally {
      setIsWorkbookExporting(false);
    }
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
              disabled={monthKey <= MIN_MONTH}
              onClick={() => {
                const month = shiftMonthKey(monthKey, -1);
                setPickedMonth(month);
                setMonthDraftOverride(null);
              }}
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Input
              type="month"
              aria-label="Select hours month"
              min={MIN_MONTH}
              max={MAX_MONTH}
              value={monthDraft}
              onChange={(event) => {
                const value = event.target.value;
                setMonthDraftOverride(value);
                if (
                  /^\d{4}-(0[1-9]|1[0-2])$/.test(value) &&
                  value >= MIN_MONTH &&
                  value <= MAX_MONTH
                ) {
                  setPickedMonth(value);
                }
              }}
              onBlur={() => setMonthDraftOverride(null)}
              controlSize="sm"
              className="w-40 rounded-none border-0 font-mono text-xs tabular-nums"
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 rounded-l-none"
              aria-label="Next month"
              disabled={monthKey >= MAX_MONTH}
              onClick={() => {
                const month = shiftMonthKey(monthKey, 1);
                setPickedMonth(month);
                setMonthDraftOverride(null);
              }}
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
          <span className="sr-only" aria-live="polite">
            Selected month {monthKey}
          </span>

          {data && data.month === monthKey && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <Badge
                variant={data.period_status === "closed" ? "secondary" : "outline"}
                className="capitalize"
              >
                {data.period_status === "closed" ? "Closed" : "Provisional · Open"}
              </Badge>
              {data.period_status === "closed" && data.closed_at && (
                <span className="text-muted-foreground text-xs">
                  Finalized{" "}
                  {new Intl.DateTimeFormat(undefined, {
                    timeZone: "Europe/Tirane",
                    dateStyle: "medium",
                  }).format(new Date(data.closed_at))}{" "}
                  by {data.closed_by_name ?? "Unknown"}
                </span>
              )}
            </div>
          )}
          <span className="text-muted-foreground inline-flex items-center gap-1 text-xs">
            <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Read-only · Approvals stay with team leadership
          </span>
          {showLatestClosedNote && (
            <span className="text-muted-foreground text-xs">Showing the latest closed month</span>
          )}
        </div>
      </div>

      {query.isLoading || (pickedMonth === null && candidateQuery.isPending) ? (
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
          {isOpenMonth && (
            <InfoCallout
              tone="warning"
              label="This month is provisional. Hours may still change, and pending or late entries can move to a later payroll month. Do not use it as final payroll."
            />
          )}
          <KpiStrip
            ariaLabel="Team overtime and standby summary metrics"
            items={[
              {
                id: "overtime",
                label: "Approved overtime",
                value: `${data.summary.approved_overtime_hours.toFixed(1)}h`,
                subtext: `${data.summary.pending_overtime_hours.toFixed(1)}h pending · ${data.summary.overtime_count} entr${data.summary.overtime_count === 1 ? "y" : "ies"}`,
              },
              {
                id: "standby",
                label: "Approved standby",
                value: `${data.summary.approved_standby_hours.toFixed(1)}h`,
                subtext: `${data.summary.pending_standby_hours.toFixed(1)}h pending · ${data.summary.standby_shifts} shift${data.summary.standby_shifts === 1 ? "" : "s"}`,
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
            ) : bandsQuery.data?.total ? (
              <span className="font-mono tabular-nums">
                Day {bandsQuery.data.total.day.toFixed(1)}h · Evening{" "}
                {bandsQuery.data.total.evening.toFixed(1)}h · Night{" "}
                {bandsQuery.data.total.night.toFixed(1)}h · Sunday/holiday{" "}
                {bandsQuery.data.total.weekend_holiday.toFixed(1)}h
                {bandsQuery.data.total.untimed > 0 &&
                  ` · No times recorded ${bandsQuery.data.total.untimed.toFixed(1)}h`}
              </span>
            ) : null}
          </div>

          <section
            aria-label="Team Overtime and Standby summary"
            className="border-border bg-card overflow-hidden rounded-xl border shadow-xs"
          >
            <div className="border-border/70 flex flex-wrap items-center gap-2 border-b px-4 py-3">
              <SearchField
                aria-label="Search overtime and standby"
                className="w-64 max-w-full"
                controlSize="sm"
                id={searchId}
                onChange={setSearch}
                placeholder="Search employee or client…"
                value={search}
              />
              <SegmentedSwitch
                ariaLabel="Filter by record category"
                options={categoryOptions}
                size="xs"
                tone="ink"
                value={category}
                onChange={setCategory}
              />
              <Select value={clientFilter} onValueChange={setClientFilter}>
                <SelectTrigger
                  aria-label="Filter overtime and standby by client"
                  className="w-40 text-xs"
                  controlSize="sm"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All team clients</SelectItem>
                  {clients.map((client) => (
                    <SelectItem key={client} value={`client:${client}`}>
                      {client}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {isFiltered && (
                <Button
                  type="button"
                  variant="ghost"
                  size="control-sm"
                  className="text-xs"
                  onClick={() => {
                    setSearch("");
                    setCategory("all");
                    setClientFilter("all");
                    setCarriedOnly(false);
                    document.getElementById(searchId)?.focus();
                  }}
                >
                  Reset filters
                </Button>
              )}
              <div className="ml-auto">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button type="button" variant="outline" size="sm" disabled={!exportReady}>
                      <Download className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                      {isWorkbookExporting ? "Preparing workbook…" : "Export team"}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-72">
                    <DropdownMenuItem
                      disabled={isWorkbookExporting}
                      onSelect={() => void exportWorkbook()}
                    >
                      Export full month workbook (.xlsx)
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={exportEntries.length === 0}
                      onSelect={() =>
                        exportCsv(exportSlug(managerName) || `manager-${managerId}`, exportEntries)
                      }
                    >
                      Export {hasTableFilters ? "filtered" : carriedOnly ? "carried" : "all"}{" "}
                      entries CSV ({exportEntries.length})
                    </DropdownMenuItem>
                    <DropdownMenuItem disabled={rows.length === 0} onSelect={exportSummaryCsv}>
                      Export visible team summary CSV ({rows.length})
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
            {rows.length === 0 ? (
              <p className="text-muted-foreground p-8 text-center text-sm">
                {hasTableFilters
                  ? "No entries match the current filters."
                  : carriedOnly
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
                    {rows.map(({ member, entries, totals }) => (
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
                            <SegmentedBar
                              className="h-1 w-20"
                              segments={[
                                {
                                  key: "approved",
                                  value: (totals.approved_overtime_hours / maxOt) * 100,
                                  className: "bg-primary rounded-full",
                                },
                              ]}
                            />
                            <span className="text-foreground font-mono text-xs tabular-nums">
                              {totals.approved_overtime_hours.toFixed(1)}h
                            </span>
                            <PendingHours hours={totals.pending_overtime_hours} />
                          </div>
                        </td>
                        <td className={TABLE_BODY_CELL_CLASS}>
                          <div className="flex items-center gap-2.5">
                            <SegmentedBar
                              className="h-1 w-20"
                              segments={[
                                {
                                  key: "approved",
                                  value: (totals.approved_standby_hours / maxSb) * 100,
                                  className: cn(toneFillClass.neutral, "rounded-full"),
                                },
                              ]}
                            />
                            <span className="text-foreground font-mono text-xs tabular-nums">
                              {totals.approved_standby_hours.toFixed(1)}h
                            </span>
                            <PendingHours hours={totals.pending_standby_hours} />
                          </div>
                        </td>
                        <td className={cn(TABLE_BODY_CELL_CLASS, "text-right")}>
                          {totals.carried_count > 0 ? (
                            <Badge variant="secondary" className="font-mono text-xs tabular-nums">
                              {totals.carried_count} carried
                            </Badge>
                          ) : (
                            <span className="text-muted-foreground font-mono text-xs tabular-nums">
                              0
                            </span>
                          )}
                        </td>
                        <td className={cn(TABLE_BODY_CELL_CLASS, "text-right")}>
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="control-icon-sm"
                              aria-label={`Export CSV for ${member.user_name}`}
                              disabled={!exportReady || entries.length === 0}
                              onClick={() => {
                                const name = exportSlug(member.user_name) || "employee";
                                exportCsv(`${name}-${member.user_id}`, entries);
                              }}
                            >
                              <Download className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="control-icon-sm"
                              aria-label={`Export Excel for ${member.user_name}`}
                              disabled={!exportReady}
                              onClick={() => void exportMemberWorkbook(member)}
                            >
                              <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="control-sm"
                              aria-haspopup="dialog"
                              aria-label={`View ${member.user_name} entries`}
                              className="gap-0.5 text-xs"
                              onClick={(event) => {
                                drawerTrigger.current = event.currentTarget;
                                setSelectedMember(member);
                              }}
                            >
                              View
                              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <PmOvertimeStandbyDrawer
            managerId={managerId}
            member={selectedMember}
            month={monthKey}
            today={data.business_today}
            entries={data.entries}
            isOpenMonth={isOpenMonth}
            open={selectedMember !== null}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              drawerTrigger.current?.focus();
            }}
            onOpenChange={(open) => {
              if (!open) setSelectedMember(null);
            }}
          />
        </>
      ) : null}
    </div>
  );
};

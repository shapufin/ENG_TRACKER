import { touchTarget } from "@/components/ui/controlSurface";
import React, { useMemo } from "react";
import { Calendar, Filter, List, RotateCcw, UserCheck, Users, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SearchField } from "@/components/ui/SearchField";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { currentBusinessMonthKey, formatDateDDMMYYYY } from "@/lib/date-format-utils";
import type { LeaveFilterStatus, LeaveFilterType } from "./LeaveKpiStrip";

export interface TlOption {
  id: number;
  full_name: string;
}

export interface LeaveWorkspaceToolbarProps {
  viewMode: "by_user" | "all";
  onViewModeChange: (mode: "by_user" | "all") => void;
  employeeCount: number;
  totalRecordCount: number;
  filteredRecordCount: number;
  searchQuery: string;
  onSearchChange: (val: string) => void;
  filterStatus: LeaveFilterStatus;
  onStatusChange: (val: LeaveFilterStatus) => void;
  filterType: LeaveFilterType;
  onTypeChange: (val: LeaveFilterType) => void;
  statusCounts: { total: number; pending: number; approved: number; rejected: number };
  typeCounts: { vacation: number; sick: number; recovery_holiday: number };
  tlFilters?: {
    italianTLs: TlOption[];
    italianTl: string;
    onItalianTlChange: (val: string) => void;
    albanianTLs: TlOption[];
    albanianTl: string;
    onAlbanianTlChange: (val: string) => void;
  };
  dateFrom: string;
  dateTo: string;
  onDateRangeChange: (from: string, to: string) => void;
  lowBalanceOnly: boolean;
  hasUserFilter?: boolean;
  onClearLowBalance: () => void;
  onResetFilters: () => void;
  /** The table's Columns menu, shown at the end of the filter row. */
  columnsMenu?: React.ReactNode;
}

const LEAVE_TYPE_LABELS: Record<Exclude<LeaveFilterType, "all">, string> = {
  vacation: "Vacation",
  sick: "Sick Leave",
  recovery_holiday: "Recovery Holiday",
};

function buildDatePresets() {
  const monthKey = currentBusinessMonthKey(); // YYYY-MM
  const [yearStr, monthStr] = monthKey.split("-");
  const year = Number(yearStr) || new Date().getFullYear();
  const month = Number(monthStr) || 1;
  const lastDayOfMonth = new Date(year, month, 0).getDate();
  const monthLabel = new Date(year, month - 1, 1).toLocaleString("en-US", { month: "short" });
  const quarter = Math.floor((month - 1) / 3) + 1;
  const qStartMonth = String((quarter - 1) * 3 + 1).padStart(2, "0");
  const qEndMonthNum = quarter * 3;
  const qEndMonth = String(qEndMonthNum).padStart(2, "0");
  const qEndDay = new Date(year, qEndMonthNum, 0).getDate();

  return [
    {
      label: `${monthLabel} ${year}`,
      start: `${year}-${String(month).padStart(2, "0")}-01`,
      end: `${year}-${String(month).padStart(2, "0")}-${String(lastDayOfMonth).padStart(2, "0")}`,
    },
    {
      label: `Q${quarter} ${year}`,
      start: `${year}-${qStartMonth}-01`,
      end: `${year}-${qEndMonth}-${String(qEndDay).padStart(2, "0")}`,
    },
    {
      label: "Summer (Jun–Aug)",
      start: `${year}-06-01`,
      end: `${year}-08-31`,
    },
    {
      label: `Full Year ${year}`,
      start: `${year}-01-01`,
      end: `${year}-12-31`,
    },
  ];
}

/**
 * 2-tier workspace toolbar matching the leave request mockup:
 * Tier 1: By Employee / All Requests segmented switcher + live scope readout
 * Tier 2: Non-wrapping filter row (SearchField, Status, Type, Manager, Line Manager, Date range popover)
 */
export const LeaveWorkspaceToolbar: React.FC<LeaveWorkspaceToolbarProps> = ({
  viewMode,
  onViewModeChange,
  employeeCount,
  totalRecordCount,
  filteredRecordCount,
  searchQuery,
  onSearchChange,
  filterStatus,
  onStatusChange,
  filterType,
  onTypeChange,
  statusCounts,
  typeCounts,
  tlFilters,
  dateFrom,
  dateTo,
  onDateRangeChange,
  lowBalanceOnly,
  hasUserFilter = false,
  onClearLowBalance,
  onResetFilters,
  columnsMenu,
}) => {
  const datePresets = useMemo(() => buildDatePresets(), []);

  const hasDateRange = Boolean(dateFrom || dateTo);
  const dateLabel = hasDateRange
    ? `${dateFrom ? formatDateDDMMYYYY(dateFrom).slice(0, 5) : "…"} – ${
        dateTo ? formatDateDDMMYYYY(dateTo).slice(0, 5) : "…"
      }`
    : "Date range";

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    filterStatus !== "all" ||
    filterType !== "all" ||
    Boolean(tlFilters && tlFilters.italianTl !== "all") ||
    Boolean(tlFilters && tlFilters.albanianTl !== "all") ||
    hasDateRange ||
    lowBalanceOnly ||
    hasUserFilter;

  const displayCount = lowBalanceOnly ? filteredRecordCount : totalRecordCount;

  return (
    <div className="border-line-subtle bg-card border-b">
      {/* Tier 1: View Mode Switcher + Live Scope Readout */}
      <div className="border-line-subtle flex flex-col gap-2.5 border-b px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div
          role="group"
          aria-label="Leave view mode"
          className="border-border bg-muted grid w-full grid-cols-2 rounded-lg border p-1 sm:inline-flex sm:w-auto sm:items-center"
        >
          {(
            [
              {
                id: "by_user" as const,
                label: "By Employee",
                count: employeeCount,
                icon: Users,
              },
              {
                id: "all" as const,
                label: "All Requests",
                count: totalRecordCount,
                icon: List,
              },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const isActive = viewMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => onViewModeChange(tab.id)}
                className={cn(
                  "flex cursor-pointer items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors",
                  isActive
                    ? "bg-card text-foreground ring-border ring-1"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <Icon
                  className={cn(
                    "h-3.5 w-3.5 shrink-0",
                    isActive ? "text-primary" : "text-muted-foreground"
                  )}
                />
                <span>{tab.label}</span>
                <span className="text-muted-foreground font-mono text-xs tabular-nums">
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="text-muted-foreground flex items-center justify-between gap-3 text-xs tabular-nums sm:justify-end">
          <span>
            {viewMode === "by_user" ? (
              <>
                <strong className="text-foreground font-semibold">{employeeCount}</strong>{" "}
                {employeeCount === 1 ? "employee" : "employees"} ·{" "}
                <strong className="text-foreground font-mono font-medium">{displayCount}</strong>{" "}
                {lowBalanceOnly ? "on page" : "requests"}
              </>
            ) : (
              <>
                <strong className="text-foreground font-mono font-semibold">{displayCount}</strong>{" "}
                {displayCount === 1 ? "request" : "requests"}
                {lowBalanceOnly ? " on page" : ""}
              </>
            )}
          </span>
        </div>
      </div>

      {/* Tier 2: filters, then the table's Columns menu; wraps when the row is full. */}
      <div className="px-4 py-3 sm:px-5">
        <div
          data-filter-toolbar=""
          className="grid w-full grid-cols-2 gap-2 lg:flex lg:flex-wrap lg:items-center"
        >
          {/* Search */}
          <div className="col-span-2 lg:min-w-[200px] lg:flex-1">
            <SearchField
              value={searchQuery}
              onChange={onSearchChange}
              placeholder="Search employee, handle, or team..."
              aria-label="Search leave requests"
              slashFocus
            />
          </div>

          {/* Status */}
          <Select
            value={filterStatus}
            onValueChange={(v) => onStatusChange(v as LeaveFilterStatus)}
          >
            <SelectTrigger
              aria-label="Filter by status"
              className={cn(
                "w-full text-xs font-medium lg:w-[144px] lg:shrink-0",
                filterStatus !== "all" && "border-primary/40 bg-primary/10 text-primary"
              )}
            >
              <div className="flex min-w-0 items-center gap-1.5">
                <Filter className="text-muted-foreground h-3.5 w-3.5 shrink-0" />
                <span className="truncate">
                  <SelectValue placeholder="All Status" />
                </span>
              </div>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Status ({statusCounts.total})</SelectItem>
              <SelectItem value="pending">Pending ({statusCounts.pending})</SelectItem>
              <SelectItem value="approved">Approved ({statusCounts.approved})</SelectItem>
              <SelectItem value="rejected">Rejected ({statusCounts.rejected})</SelectItem>
            </SelectContent>
          </Select>

          {/* Leave Type */}
          <Select value={filterType} onValueChange={(v) => onTypeChange(v as LeaveFilterType)}>
            <SelectTrigger
              aria-label="Filter by leave type"
              className={cn(
                "w-full text-xs font-medium lg:w-[152px] lg:shrink-0",
                filterType !== "all" && "border-primary/40 bg-primary/10 text-primary"
              )}
            >
              <SelectValue placeholder="All Types" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Types</SelectItem>
              <SelectItem value="vacation">Vacation ({typeCounts.vacation})</SelectItem>
              <SelectItem value="sick">Sick Leave ({typeCounts.sick})</SelectItem>
              <SelectItem value="recovery_holiday">
                Recovery Holiday ({typeCounts.recovery_holiday})
              </SelectItem>
            </SelectContent>
          </Select>

          {/* Manager & Line Manager (HR / Admin) */}
          {tlFilters && (
            <>
              <Select value={tlFilters.italianTl} onValueChange={tlFilters.onItalianTlChange}>
                <SelectTrigger
                  aria-label="All Managers"
                  className={cn(
                    "w-full text-xs font-medium lg:w-[152px] lg:shrink-0",
                    tlFilters.italianTl !== "all" && "border-primary/40 bg-primary/10 text-primary"
                  )}
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <UserCheck className="text-muted-foreground h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">
                      <SelectValue placeholder="All Managers" />
                    </span>
                  </div>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Managers</SelectItem>
                  {tlFilters.italianTLs.map((tl) => (
                    <SelectItem key={tl.id} value={String(tl.id)}>
                      {tl.full_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={tlFilters.albanianTl} onValueChange={tlFilters.onAlbanianTlChange}>
                <SelectTrigger
                  aria-label="All Line Managers"
                  className={cn(
                    "w-full text-xs font-medium lg:w-[156px] lg:shrink-0",
                    tlFilters.albanianTl !== "all" && "border-primary/40 bg-primary/10 text-primary"
                  )}
                >
                  <SelectValue placeholder="All Line Managers" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Line Managers</SelectItem>
                  {tlFilters.albanianTLs.map((tl) => (
                    <SelectItem key={tl.id} value={String(tl.id)}>
                      {tl.full_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </>
          )}

          {/* Date Range Popover */}
          <Popover>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="outline"
                aria-label="Filter date range"
                className={cn(
                  touchTarget,
                  "col-span-2 w-full justify-start gap-1.5 px-3 text-xs font-medium lg:col-span-1 lg:w-auto lg:shrink-0 lg:justify-center",
                  hasDateRange && "border-primary/40 bg-primary/10 text-primary"
                )}
              >
                <Calendar className="text-muted-foreground h-3.5 w-3.5 shrink-0" />
                <span className={cn(hasDateRange && "font-mono tabular-nums")}>{dateLabel}</span>
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-72">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-foreground text-xs font-semibold">Filter date range</span>
                  {hasDateRange && (
                    <button
                      type="button"
                      onClick={() => onDateRangeChange("", "")}
                      className="text-primary cursor-pointer text-xs font-medium hover:underline"
                    >
                      Clear
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {datePresets.map((preset) => {
                    const isPresetActive = dateFrom === preset.start && dateTo === preset.end;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        aria-pressed={isPresetActive}
                        onClick={() => onDateRangeChange(preset.start, preset.end)}
                        className={cn(
                          "cursor-pointer rounded-md border px-2 py-1.5 text-left text-xs font-medium transition-colors",
                          isPresetActive
                            ? "border-primary/40 bg-primary/10 text-primary"
                            : "border-border bg-muted/60 text-muted-foreground hover:bg-muted"
                        )}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>

                <div className="border-line-subtle grid grid-cols-2 gap-2 border-t pt-2.5">
                  <div>
                    <label
                      htmlFor="leave-filter-from"
                      className="text-muted-foreground mb-1 block text-xs"
                    >
                      From
                    </label>
                    <Input
                      id="leave-filter-from"
                      type="date"
                      value={dateFrom}
                      onChange={(e) => onDateRangeChange(e.target.value, dateTo)}
                      className="px-2 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="leave-filter-to"
                      className="text-muted-foreground mb-1 block text-xs"
                    >
                      To
                    </label>
                    <Input
                      id="leave-filter-to"
                      type="date"
                      value={dateTo}
                      min={dateFrom || undefined}
                      onChange={(e) => onDateRangeChange(dateFrom, e.target.value)}
                      className="px-2 font-mono text-xs"
                    />
                  </div>
                </div>
              </div>
            </PopoverContent>
          </Popover>
          {columnsMenu}
        </div>

        {/* Progressive-Disclosure Active Filter Strip */}
        {hasActiveFilters && (
          <div className="border-line-subtle text-muted-foreground mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t pt-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-foreground font-medium tabular-nums">
                {displayCount} {displayCount === 1 ? "matching request" : "matching requests"}
                {lowBalanceOnly ? " on this page" : ""}
              </span>
              {filterStatus !== "all" && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    Status:{" "}
                    <strong className="text-foreground font-medium capitalize">
                      {filterStatus}
                    </strong>
                  </span>
                </>
              )}
              {filterType !== "all" && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    Type:{" "}
                    <strong className="text-foreground font-medium">
                      {LEAVE_TYPE_LABELS[filterType]}
                    </strong>
                  </span>
                </>
              )}
              {lowBalanceOnly && (
                <>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={onClearLowBalance}
                    className="text-tone-danger-text inline-flex cursor-pointer items-center gap-1 font-medium hover:underline"
                  >
                    Low balance watch (≤5d)
                    <X className="h-3 w-3" />
                  </button>
                </>
              )}
              {hasUserFilter && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>User filter active</span>
                </>
              )}
              {hasDateRange && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{dateLabel}</span>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={onResetFilters}
              className="text-muted-foreground hover:text-foreground inline-flex cursor-pointer items-center gap-1 font-medium"
            >
              <RotateCcw className="h-3 w-3" />
              Reset filters
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

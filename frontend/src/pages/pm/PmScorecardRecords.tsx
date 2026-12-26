import { useMemo } from "react";
import {
  CalendarX2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  Lock,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchField } from "@/components/ui/SearchField";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  TABLE_ACTIONS_CELL_CLASS,
  TABLE_ACTIONS_HEAD_CLASS,
  TABLE_BODY_CELL_CLASS,
  TABLE_BODY_DIVIDER_CLASS,
  TABLE_HEAD_CELL_CLASS,
  TABLE_HEAD_ROW_CLASS,
  TABLE_ROW_HOVER_CLASS,
} from "@/components/ui/tableStyles";
import { toneSurfaceClass } from "@/components/ui/tone";
import { formatShortDateRange } from "@/lib/pmLeaveUtils";
import { cn } from "@/lib/utils";
import {
  PM_RECORD_TYPE_LABELS,
  type PmGovernanceKind,
  type PmGovernanceRecord,
  type PmScorecardLineManagerRow,
} from "@/services/pmScorecardService";
import { CardFooterBand, CardHeaderBand } from "@/components/ui/CardBands";
import { PM_SCORECARD_STATUS_OPTIONS, type PeriodPreset } from "./pmScorecardFilters";

interface PmScorecardRecordsProps {
  selectedManager: PmScorecardLineManagerRow | null;
  managers: PmScorecardLineManagerRow[];
  currentYear: number;
  search: string;
  onSearchChange: (value: string) => void;
  managerFilter: string;
  onManagerFilterChange: (value: string) => void;
  typeFilter: "all" | PmGovernanceKind;
  onTypeChange: (value: string) => void;
  statusFilter: string;
  onStatusChange: (value: string) => void;
  periodPreset: PeriodPreset;
  onPeriodChange: (value: string) => void;
  customFrom: string;
  customTo: string;
  onCustomFromChange: (value: string) => void;
  onCustomToChange: (value: string) => void;
  activeFilterParts: string[];
  onClearFilters: () => void;
  records: PmGovernanceRecord[];
  totalCount: number;
  page: number;
  totalPages: number;
  startRow: number;
  endRow: number;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  onPageChange: (page: number) => void;
  selectedRecord: PmGovernanceRecord | null;
  onSelectRecord: (record: PmGovernanceRecord, trigger?: HTMLElement | null) => void;
}

const KIND_ICONS: Record<PmGovernanceKind, LucideIcon> = {
  meeting: Users,
  idle: Clock,
  absence: CalendarX2,
  review: ClipboardList,
  pip: ShieldAlert,
  promotion: TrendingUp,
};

/** Amber needs someone's action, blue is under way, everything else is settled. */
function recordStatusClass(status: string): string {
  if (["unaddressed", "awaiting_approval", "open", "nominated"].includes(status))
    return toneSurfaceClass.warning;
  if (status === "active") return toneSurfaceClass.info;
  return "";
}

function RecordType({ record }: { record: PmGovernanceRecord }) {
  const Icon = KIND_ICONS[record.kind];
  return (
    <span className="text-foreground inline-flex items-center gap-1.5 text-xs whitespace-nowrap">
      <Icon className="text-muted-foreground h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {PM_RECORD_TYPE_LABELS[record.kind]}
      {record.is_one_on_one ? " · 1-on-1" : ""}
    </span>
  );
}

function meetingContentLabel(record: { pm_note?: string | null; shared_summary?: string | null }) {
  if (record.pm_note?.trim())
    return record.shared_summary?.trim() ? "Note and minutes" : "Note only";
  return record.shared_summary?.trim() ? "Minutes only" : "No shared content";
}

export function PmScorecardRecords({
  selectedManager,
  managers,
  currentYear,
  search,
  onSearchChange,
  managerFilter,
  onManagerFilterChange,
  typeFilter,
  onTypeChange,
  statusFilter,
  onStatusChange,
  periodPreset,
  onPeriodChange,
  customFrom,
  customTo,
  onCustomFromChange,
  onCustomToChange,
  activeFilterParts,
  onClearFilters,
  records,
  totalCount,
  page,
  totalPages,
  startRow,
  endRow,
  isLoading,
  isError,
  onRetry,
  onPageChange,
  selectedRecord,
  onSelectRecord,
}: PmScorecardRecordsProps) {
  const statusOptions = useMemo(
    () => (typeFilter === "all" ? undefined : PM_SCORECARD_STATUS_OPTIONS[typeFilter]),
    [typeFilter]
  );

  return (
    <div className="space-y-4">
      {selectedManager && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <p className="text-muted-foreground">
            Scoped to <span className="text-foreground font-medium">{selectedManager.name}</span>
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onManagerFilterChange("all")}
          >
            All Line Managers
          </Button>
        </div>
      )}

      <section
        aria-label="Records filters"
        className="border-border bg-card space-y-3 rounded-xl border p-4 shadow-xs"
      >
        <div className="flex flex-wrap items-center gap-2">
          <SearchField
            aria-label="Search governance records"
            placeholder="Search title, person, team, summary..."
            value={search}
            onChange={onSearchChange}
            className="w-full sm:w-96"
          />
          <Select
            value={managerFilter}
            onValueChange={(value) => {
              onManagerFilterChange(value);
            }}
          >
            <SelectTrigger aria-label="Line Manager filter" className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Line Managers</SelectItem>
              {managers.map((lm) => (
                <SelectItem key={lm.id} value={String(lm.id)}>
                  {lm.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={typeFilter} onValueChange={onTypeChange}>
            <SelectTrigger aria-label="Record type filter" className="w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All types</SelectItem>
              <SelectItem value="meeting">Meeting</SelectItem>
              <SelectItem value="idle">Idle</SelectItem>
              <SelectItem value="absence">Absence</SelectItem>
              <SelectItem value="review">Review</SelectItem>
              <SelectItem value="pip">PIP</SelectItem>
              <SelectItem value="promotion">Promotion</SelectItem>
            </SelectContent>
          </Select>
          {statusOptions && (
            <>
              <Select
                value={statusFilter}
                onValueChange={(value) => {
                  onStatusChange(value);
                }}
              >
                <SelectTrigger aria-label="Status filter" className="w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {statusOptions.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {statusFilter !== "all" && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => onStatusChange("all")}
                >
                  Reset status
                </Button>
              )}
            </>
          )}
          <Select value={periodPreset} onValueChange={onPeriodChange}>
            <SelectTrigger aria-label="Period filter" className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all_time">All time</SelectItem>
              <SelectItem value="this_month">This month</SelectItem>
              <SelectItem value="last_30d">Last 30 days</SelectItem>
              <SelectItem value="last_90d">Last 90 days</SelectItem>
              <SelectItem value="current_year">{currentYear}</SelectItem>
              <SelectItem value="previous_year">{currentYear - 1}</SelectItem>
              <SelectItem value="custom">Custom range</SelectItem>
            </SelectContent>
          </Select>
          {activeFilterParts.length > 0 && (
            <Button type="button" variant="ghost" size="sm" onClick={onClearFilters}>
              <X className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
              Clear filters
            </Button>
          )}
        </div>

        {periodPreset === "custom" && (
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1">
              <Label htmlFor="pm-scorecard-from" className="text-muted-foreground text-xs">
                From
              </Label>
              <Input
                id="pm-scorecard-from"
                type="date"
                value={customFrom}
                onChange={(e) => onCustomFromChange(e.target.value)}
                className="w-36 font-mono text-xs tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="pm-scorecard-to" className="text-muted-foreground text-xs">
                To
              </Label>
              <Input
                id="pm-scorecard-to"
                type="date"
                value={customTo}
                onChange={(e) => onCustomToChange(e.target.value)}
                className="w-36 font-mono text-xs tabular-nums"
              />
            </div>
          </div>
        )}

        {activeFilterParts.length > 0 && (
          <p className="text-muted-foreground text-xs">
            Active filters: {activeFilterParts.join(" · ")}
          </p>
        )}
      </section>

      <section
        aria-label="Governance records"
        className="border-border bg-card overflow-hidden rounded-xl border shadow-xs"
      >
        <CardHeaderBand
          title="Governance records & shared notes"
          description="What your Line Managers shared with you, and their notes for you."
          actions={
            <Button
              type="button"
              variant="outline"
              size="control-icon-sm"
              aria-label="Refresh records"
              disabled={isLoading}
              onClick={onRetry}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          }
        />
        {isLoading ? (
          <div className="space-y-3 p-5" aria-busy="true" aria-label="Loading records">
            {[0, 1, 2].map((i) => (
              <div key={i} className="bg-muted h-12 animate-pulse rounded-md" />
            ))}
          </div>
        ) : isError ? (
          <div className="p-4">
            <ErrorCard
              title="Could not load governance records"
              message="Please retry to fetch shared governance records."
              onRetry={onRetry}
            />
          </div>
        ) : records.length === 0 ? (
          <div className="space-y-2 px-5 py-10 text-center">
            <p className="text-foreground text-sm font-medium">
              No governance records match the active filters.
            </p>
            {typeFilter === "meeting" && statusFilter === "one_on_one" && (
              <p className="text-muted-foreground text-sm">
                A 1-on-1 appears here when the Line Manager shares it with you.
              </p>
            )}
            {activeFilterParts.length > 0 && (
              <Button type="button" size="sm" variant="outline" onClick={onClearFilters}>
                Clear filters
              </Button>
            )}
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className={TABLE_HEAD_ROW_CLASS}>
                    <th className={TABLE_HEAD_CELL_CLASS}>Date</th>
                    <th className={TABLE_HEAD_CELL_CLASS}>Type</th>
                    <th className={TABLE_HEAD_CELL_CLASS}>
                      {selectedManager ? "Person" : "Person / Line Manager"}
                    </th>
                    <th className={TABLE_HEAD_CELL_CLASS}>Record</th>
                    <th className={TABLE_HEAD_CELL_CLASS}>Status</th>
                    <th className={cn(TABLE_HEAD_CELL_CLASS, TABLE_ACTIONS_HEAD_CLASS)}>View</th>
                  </tr>
                </thead>
                <tbody className={TABLE_BODY_DIVIDER_CLASS}>
                  {records.map((rec) => {
                    const isSelected = selectedRecord?.id === rec.id;
                    const hasNote = Boolean(rec.pm_note?.trim() || rec.shared_summary?.trim());
                    return (
                      <tr
                        key={rec.id}
                        className={cn(TABLE_ROW_HOVER_CLASS, isSelected && "bg-accent/50")}
                      >
                        <td
                          className={cn(
                            TABLE_BODY_CELL_CLASS,
                            "font-mono text-xs whitespace-nowrap tabular-nums"
                          )}
                        >
                          {formatShortDateRange(rec.recorded_date, rec.recorded_date)}
                        </td>
                        <td className={TABLE_BODY_CELL_CLASS}>
                          <RecordType record={rec} />
                        </td>
                        <td className={TABLE_BODY_CELL_CLASS}>
                          <p className="text-foreground font-medium">{rec.person_name}</p>
                          {!selectedManager && (
                            <p className="text-muted-foreground text-xs">{rec.line_manager_name}</p>
                          )}
                        </td>
                        <td className={TABLE_BODY_CELL_CLASS}>
                          <div className="flex items-center gap-1.5">
                            <span className="text-foreground font-medium">{rec.title}</span>
                            {!hasNote && (
                              <Lock
                                role="img"
                                className="text-muted-foreground h-3.5 w-3.5 shrink-0"
                                aria-label="Summary restricted or unavailable"
                              />
                            )}
                          </div>
                        </td>
                        <td className={TABLE_BODY_CELL_CLASS}>
                          <Badge
                            variant="secondary"
                            className={cn(
                              "text-xs whitespace-nowrap",
                              recordStatusClass(rec.status)
                            )}
                          >
                            {rec.kind === "meeting" ? meetingContentLabel(rec) : rec.status_label}
                          </Badge>
                        </td>
                        <td className={cn(TABLE_BODY_CELL_CLASS, TABLE_ACTIONS_CELL_CLASS)}>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            aria-label={`View ${rec.title}`}
                            onClick={(event) => onSelectRecord(rec, event.currentTarget)}
                          >
                            View
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="divide-border/50 divide-y md:hidden">
              {records.map((rec) => {
                const hasNote = Boolean(rec.pm_note?.trim() || rec.shared_summary?.trim());
                return (
                  <div key={rec.id} className="space-y-2 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <RecordType record={rec} />
                        <Badge
                          variant="secondary"
                          className={cn("text-xs", recordStatusClass(rec.status))}
                        >
                          {rec.kind === "meeting" ? meetingContentLabel(rec) : rec.status_label}
                        </Badge>
                      </div>
                      <span className="text-muted-foreground font-mono text-xs tabular-nums">
                        {formatShortDateRange(rec.recorded_date, rec.recorded_date)}
                      </span>
                    </div>
                    <p className="text-foreground flex items-center gap-1.5 text-sm font-medium">
                      {rec.title}
                      {!hasNote && (
                        <Lock
                          role="img"
                          className="text-muted-foreground h-3.5 w-3.5 shrink-0"
                          aria-label="Summary restricted or unavailable"
                        />
                      )}
                    </p>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-muted-foreground">
                        {rec.person_name}
                        {!selectedManager ? ` · ${rec.line_manager_name}` : ""}
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-label={`View ${rec.title}`}
                        onClick={(event) => onSelectRecord(rec, event.currentTarget)}
                      >
                        View
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>

            <CardFooterBand>
              <span className="text-muted-foreground font-mono tabular-nums">
                Showing {startRow}–{endRow} of {totalCount} · Page {page} of {totalPages}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={page <= 1}
                  onClick={() => onPageChange(page - 1)}
                >
                  <ChevronLeft className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                  Previous
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={page >= totalPages}
                  onClick={() => onPageChange(page + 1)}
                >
                  Next
                  <ChevronRight className="ml-1 h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </div>
            </CardFooterBand>
          </>
        )}
      </section>
    </div>
  );
}

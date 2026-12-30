import React, { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StatusBadge } from "@/components/ui/StatusBadge";
import {
  TABLE_BODY_CELL_CLASS,
  TABLE_BODY_DIVIDER_CLASS,
  TABLE_HEAD_CELL_CLASS,
  TABLE_HEAD_ROW_CLASS,
  TABLE_ROW_HOVER_CLASS,
} from "@/components/ui/tableStyles";
import {
  APP_INCEPTION_YEAR,
  currentBusinessDateISO,
  currentBusinessYear,
  formatDateTime,
} from "@/lib/date-format-utils";
import {
  canShowPmLeaveNote,
  formatLeaveTypeLabel,
  formatShortDateRange,
  shiftIsoDate,
} from "@/lib/pmLeaveUtils";
import { leaveService } from "@/services/leaveService";
import { pmWorkspaceService } from "@/services/pmWorkspaceService";
import { PmDecisionTable } from "./PmDecisionTable";

type QueueStatusFilter = "pending" | "approved" | "rejected" | "cancelled" | "all";
const PAGE_SIZE = 20;

export const PmLeaveQueuePage: React.FC = () => {
  const [statusFilter, setStatusFilter] = useState<QueueStatusFilter>("pending");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [yearFilter, setYearFilter] = useState<string>("all");
  const [page, setPage] = useState(1);

  const todayIso = currentBusinessDateISO();
  const currentYear = currentBusinessYear();
  const yearOptions = Array.from(
    { length: Math.max(0, currentYear + 2 - APP_INCEPTION_YEAR) },
    (_, index) => currentYear + 1 - index
  );

  const params = useMemo(
    () => ({
      page,
      page_size: PAGE_SIZE,
      ...(statusFilter !== "all" ? { status: statusFilter } : {}),
      ...(typeFilter !== "all" ? { request_type: typeFilter } : {}),
      ...(yearFilter !== "all" ? { year: Number(yearFilter) } : {}),
    }),
    [page, statusFilter, typeFilter, yearFilter]
  );

  const lmQuery = useQuery({
    queryKey: ["pm", "workspace", "line-managers"],
    queryFn: () => pmWorkspaceService.getLineManagers(),
  });

  const queueQuery = useQuery({
    queryKey: ["pm", "leave", params],
    queryFn: () => leaveService.getPmRequests(params),
    placeholderData: keepPreviousData,
  });

  const rows = useMemo(
    () => (queueQuery.isPlaceholderData ? [] : (queueQuery.data?.results ?? [])),
    [queueQuery.data, queueQuery.isPlaceholderData]
  );
  const totalCount = queueQuery.isPlaceholderData ? 0 : (queueQuery.data?.count ?? 0);
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  if (queueQuery.isSuccess && !queueQuery.isPlaceholderData && page > totalPages) {
    setPage(totalPages);
  }
  const pendingRows = useMemo(() => rows.filter((r) => r.status === "pending"), [rows]);

  const overlapWindow = useMemo(() => {
    if (pendingRows.length === 0) {
      return { from: todayIso, to: shiftIsoDate(todayIso, 30) };
    }
    let minStart = pendingRows[0].start_date;
    let maxEnd = pendingRows[0].end_date;
    for (const req of pendingRows) {
      if (req.start_date < minStart) minStart = req.start_date;
      if (req.end_date > maxEnd) maxEnd = req.end_date;
    }
    const maxEndCap = shiftIsoDate(minStart, 399);
    return { from: minStart, to: maxEnd > maxEndCap ? maxEndCap : maxEnd };
  }, [pendingRows, todayIso]);

  const leaveWindowQuery = useQuery({
    queryKey: ["pm", "workspace", "leave", overlapWindow],
    queryFn: () => pmWorkspaceService.getLeaveWindow(overlapWindow),
    enabled: pendingRows.length > 0 && statusFilter === "pending",
  });

  const handleFilterChange = <T,>(setter: (v: T) => void, value: T) => {
    setter(value);
    setPage(1);
  };

  return (
    <div className="space-y-5">
      <header className="space-y-2">
        <Link
          to="/pm/line-managers"
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs font-medium transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to Line Managers
        </Link>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-foreground text-page-title font-bold tracking-tight">
              Line Manager Leave Queue
            </h1>
            <p className="text-muted-foreground mt-0.5 text-xs">
              Approve or reject pending leave and review past decisions for your paired Line
              Managers.
            </p>
          </div>
          <Badge variant="secondary" className="font-mono text-xs tabular-nums">
            {totalCount} request{totalCount === 1 ? "" : "s"}
          </Badge>
        </div>
      </header>

      <section
        aria-label="Leave queue filters"
        className="border-border bg-card shadow-card grid gap-3 rounded-xl border p-4 sm:grid-cols-3"
      >
        <div className="space-y-1">
          <Label htmlFor="pm-queue-status" className="text-muted-foreground text-xs">
            Status
          </Label>
          <Select
            value={statusFilter}
            onValueChange={(v) => handleFilterChange(setStatusFilter, v as QueueStatusFilter)}
          >
            <SelectTrigger id="pm-queue-status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="approved">Approved</SelectItem>
              <SelectItem value="rejected">Rejected</SelectItem>
              <SelectItem value="cancelled">Cancelled</SelectItem>
              <SelectItem value="all">All statuses</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="pm-queue-type" className="text-muted-foreground text-xs">
            Request type
          </Label>
          <Select value={typeFilter} onValueChange={(v) => handleFilterChange(setTypeFilter, v)}>
            <SelectTrigger id="pm-queue-type">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All types</SelectItem>
              <SelectItem value="vacation">Annual leave</SelectItem>
              <SelectItem value="sick">Sick leave</SelectItem>
              <SelectItem value="recovery_holiday">Recovery holiday</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="pm-queue-year" className="text-muted-foreground text-xs">
            Year
          </Label>
          <Select value={yearFilter} onValueChange={(v) => handleFilterChange(setYearFilter, v)}>
            <SelectTrigger id="pm-queue-year">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All years</SelectItem>
              {yearOptions.map((y) => (
                <SelectItem key={y} value={String(y)}>
                  {y}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </section>

      {statusFilter === "pending" ? (
        <PmDecisionTable
          requests={pendingRows}
          totalCount={totalCount}
          lineManagers={lmQuery.data?.results ?? []}
          windowRows={leaveWindowQuery.data?.results ?? []}
          overlapWindow={leaveWindowQuery.data}
          overlapStatus={
            leaveWindowQuery.isError ? "error" : leaveWindowQuery.isPending ? "loading" : "ready"
          }
          todayIso={lmQuery.data?.business_today ?? todayIso}
          isLoading={queueQuery.isLoading || queueQuery.isPlaceholderData}
          isError={queueQuery.isError}
          onRetry={() => void queueQuery.refetch()}
        />
      ) : (
        <section
          aria-label="Line Manager leave history"
          className="border-border bg-card shadow-card overflow-hidden rounded-xl border"
        >
          {queueQuery.isLoading || queueQuery.isPlaceholderData ? (
            <div className="space-y-3 p-5" aria-busy="true">
              {[0, 1, 2].map((idx) => (
                <div key={idx} className="bg-muted h-12 animate-pulse rounded-md" />
              ))}
            </div>
          ) : queueQuery.isError ? (
            <div className="p-4">
              <ErrorCard
                title="Could not load Line Manager leave history"
                message="Please retry to fetch the leave queue."
                onRetry={() => void queueQuery.refetch()}
              />
            </div>
          ) : rows.length === 0 ? (
            <p className="text-muted-foreground px-5 py-10 text-center text-sm">
              No Line Manager leave requests match the active filters.
            </p>
          ) : (
            <>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-sm">
                  <thead>
                    <tr className={TABLE_HEAD_ROW_CLASS}>
                      <th className={TABLE_HEAD_CELL_CLASS}>Line Manager</th>
                      <th className={TABLE_HEAD_CELL_CLASS}>Dates &amp; type</th>
                      <th className={TABLE_HEAD_CELL_CLASS}>Status</th>
                      <th className={TABLE_HEAD_CELL_CLASS}>Decided by</th>
                      <th className={TABLE_HEAD_CELL_CLASS}>Note</th>
                    </tr>
                  </thead>
                  <tbody className={TABLE_BODY_DIVIDER_CLASS}>
                    {rows.map((row) => (
                      <tr key={row.id} className={TABLE_ROW_HOVER_CLASS}>
                        <td className={TABLE_BODY_CELL_CLASS}>
                          <p className="text-foreground font-medium">
                            {row.user_full_name || row.user_name || `User #${row.user}`}
                          </p>
                          <p className="text-muted-foreground text-xs">{row.team_name ?? ""}</p>
                        </td>
                        <td className={TABLE_BODY_CELL_CLASS}>
                          <p className="text-foreground font-mono text-xs whitespace-nowrap tabular-nums">
                            {formatShortDateRange(row.start_date, row.end_date)} (
                            {row.days_requested}d)
                          </p>
                          <p className="text-muted-foreground text-xs">
                            {formatLeaveTypeLabel(row.request_type)}
                          </p>
                        </td>
                        <td className={TABLE_BODY_CELL_CLASS}>
                          <StatusBadge variant={row.status} isCompact />
                        </td>
                        <td className={TABLE_BODY_CELL_CLASS}>
                          <p className="text-foreground text-xs">{row.approved_by_name ?? "—"}</p>
                          {row.approved_at && (
                            <p className="text-muted-foreground font-mono text-xs tabular-nums">
                              {formatDateTime(row.approved_at)}
                            </p>
                          )}
                        </td>
                        <td className={TABLE_BODY_CELL_CLASS}>
                          <p className="text-muted-foreground max-w-xs truncate text-xs">
                            {canShowPmLeaveNote(row, lmQuery.data?.business_today ?? todayIso)
                              ? row.reason || "—"
                              : "—"}
                          </p>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="divide-line-subtle divide-y md:hidden">
                {rows.map((row) => (
                  <div key={row.id} className="space-y-2 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-foreground text-sm font-medium">
                        {row.user_full_name || row.user_name || `User #${row.user}`}
                      </p>
                      <StatusBadge variant={row.status} isCompact />
                    </div>
                    <p className="text-foreground font-mono text-xs tabular-nums">
                      {formatShortDateRange(row.start_date, row.end_date)} ({row.days_requested}d) ·{" "}
                      {formatLeaveTypeLabel(row.request_type)}
                    </p>
                    {row.approved_by_name && (
                      <p className="text-muted-foreground text-xs">
                        {row.approved_by_name ? `Decided by ${row.approved_by_name}` : ""}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between text-xs">
          <span className="text-muted-foreground font-mono tabular-nums">
            Page {page} of {totalPages}
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeft className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
              Previous
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Next
              <ChevronRight className="ml-1 h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogBody,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { toneFillClass, toneSurfaceClass, toneTextClass } from "@/components/ui/tone";
import { StatusBadge, type StatusVariant } from "@/components/ui/StatusBadge";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Input } from "@/components/ui/input";
import { LoadingCard } from "@/components/ui/LoadingCard";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Stethoscope,
  Sun,
  Trash2,
  User as UserIcon,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { currentBusinessMonthKey, formatDateDDMMYYYY } from "@/lib/date-format-utils";
import { leaveDaysLabel } from "@/components/leave/leaveDuration";
import { leaveService } from "@/services/leaveService";
import { useAuth } from "@/hooks/useAuth";
import { usePageGoneReset } from "../hooks/usePageGoneReset";
import type { LeaveRequest } from "@/types";
import { SegmentedBar } from "@/components/ui/progress";

const BASELINE_ALLOWANCE = 20;
const MONTH_LABELS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const QUICK_REJECT_REASONS = [
  "Insufficient paid balance",
  "Team coverage conflict",
  "Year-end freeze window",
];

export interface SelectedUserTarget {
  userId: number;
  userName: string;
  userFullName: string;
  userCode?: string | null;
  teamName?: string | null;
  userLeaveBalance?: number;
  totalRequests?: number;
  pendingCount?: number;
  approvedVacationDays?: number;
  pendingVacationDays?: number;
}

interface UserLeaveRequestsModalProps {
  user: SelectedUserTarget | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onApprove: (id: number) => void;
  onReject: (id: number, reason: string) => void;
  onDelete?: (id: number) => void;
  canDelete?: boolean;
  isDecisionPending?: boolean;
  currentIndex?: number;
  totalEmployees?: number;
  onStepEmployee?: (delta: -1 | 1) => void;
}

/** Counts inclusive calendar days of [startStr, endStr] falling inside each month (0..11) of `year`. */
function countOverlapDaysByMonth(startStr: string, endStr: string, year: number): number[] {
  const counts = new Array<number>(12).fill(0);
  const start = new Date(`${startStr}T00:00:00Z`);
  const end = new Date(`${endStr}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
    return counts;
  }
  const yearStart = new Date(Date.UTC(year, 0, 1));
  const yearEnd = new Date(Date.UTC(year, 11, 31));
  const clampedStart = start < yearStart ? yearStart : start;
  const clampedEnd = end > yearEnd ? yearEnd : end;
  if (clampedEnd < clampedStart) return counts;

  for (let m = 0; m < 12; m++) {
    const mStart = new Date(Date.UTC(year, m, 1));
    const mEnd = new Date(Date.UTC(year, m + 1, 0));
    const oStart = clampedStart > mStart ? clampedStart : mStart;
    const oEnd = clampedEnd < mEnd ? clampedEnd : mEnd;
    if (oEnd >= oStart) {
      counts[m] = Math.floor((oEnd.getTime() - oStart.getTime()) / 86400000) + 1;
    }
  }
  return counts;
}

function TypeLabel({ request }: { request: LeaveRequest }) {
  const t = request.request_type;
  const toneClass =
    t === "vacation"
      ? toneTextClass.info
      : t === "recovery_holiday"
        ? toneTextClass.success
        : toneTextClass.warning;
  const label =
    request.request_type_display ||
    (
      {
        vacation: "Vacation",
        sick: "Sick Leave",
        recovery_holiday: "Recovery Holiday",
      } as const
    )[t];

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap",
        toneClass
      )}
    >
      {t === "vacation" ? (
        <Sun className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      ) : t === "recovery_holiday" ? (
        <Calendar className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      ) : (
        <Stethoscope className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      )}
      <span>{label}</span>
    </span>
  );
}

/**
 * Employee leave review modal with employee stepper, current-year 12-month rhythm strip,
 * pinned Awaiting review zone (balance-overdraft warning + quick reject chips),
 * and flat divide-y history. Preserves self-approval guard and server summary queries.
 */
export const UserLeaveRequestsModal: React.FC<UserLeaveRequestsModalProps> = ({
  user,
  open,
  onOpenChange,
  onApprove,
  onReject,
  onDelete,
  canDelete = false,
  isDecisionPending = false,
  currentIndex = -1,
  totalEmployees = 0,
  onStepEmployee,
}) => {
  const { user: currentUser } = useAuth();
  const [rejectingId, setRejectingId] = useState<number | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [historyFilter, setHistoryFilter] = useState<"all" | "approved" | "rejected">("all");
  const [activeMonthIdx, setActiveMonthIdx] = useState<number | null>(null);

  const userId = user?.userId;
  const [historyPageState, setHistoryPageState] = useState({ userId, page: 1 });
  const historyPage = historyPageState.userId === userId ? historyPageState.page : 1;
  const setHistoryPage = useCallback(
    (page: number) => setHistoryPageState({ userId, page }),
    [userId]
  );

  const [prevUserId, setPrevUserId] = useState<number | undefined>(userId);
  if (userId !== prevUserId) {
    setPrevUserId(userId);
    setRejectingId(null);
    setRejectionReason("");
    setDeletingId(null);
    setHistoryFilter("all");
    setActiveMonthIdx(null);
  }

  // Keyboard Left/Right arrow navigation between employees when modal is open
  useEffect(() => {
    if (!open || !user || !onStepEmployee || totalEmployees <= 1) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        onStepEmployee(-1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        onStepEmployee(1);
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, user, onStepEmployee, totalEmployees]);

  const {
    data: historyData,
    error: historyQueryError,
    isLoading: historyLoading,
    isError: historyError,
    refetch: refetchHistory,
  } = useQuery({
    queryKey: ["admin", "leaves", "user-modal-requests", userId, historyPage],
    queryFn: () =>
      leaveService.getAdminRequests({ user: String(userId), page_size: 100, page: historyPage }),
    enabled: open && Boolean(userId),
    staleTime: 0,
    refetchOnWindowFocus: false,
  });
  usePageGoneReset(historyQueryError, historyPage, setHistoryPage);

  const {
    data: summaryData,
    isLoading: summaryLoading,
    isError: summaryError,
    refetch: refetchSummary,
  } = useQuery({
    queryKey: ["admin", "leaves", "user-modal-summary", userId],
    queryFn: () => leaveService.getAdminUserSummaries({ user: String(userId), page_size: 1 }),
    enabled: open && Boolean(userId),
    staleTime: 0,
    refetchOnWindowFocus: false,
  });

  const requests: LeaveRequest[] = useMemo(() => historyData?.results ?? [], [historyData]);
  const summary = summaryData?.results?.[0];
  const isLoading = historyLoading || summaryLoading;
  const deletingRequest = requests.find((request) => request.id === deletingId);
  const rhythmYear = useMemo(() => Number(currentBusinessMonthKey().slice(0, 4)) || 2026, []);

  const totalRequests = summary?.request_count ?? historyData?.count ?? requests.length;
  const totalDays = useMemo(
    () => requests.reduce((sum, r) => sum + (Number(r.days_requested) || 0), 0),
    [requests]
  );
  const pendingRequests = useMemo(() => requests.filter((r) => r.status === "pending"), [requests]);
  const approvedCount = useMemo(
    () => requests.filter((r) => r.status === "approved").length,
    [requests]
  );
  const rejectedCount = useMemo(
    () => requests.filter((r) => r.status === "rejected").length,
    [requests]
  );

  // Split each request by calendar overlap across the 12 months of the current business year.
  const monthlyRhythm = useMemo(() => {
    const months = Array.from({ length: 12 }, (_, idx) => ({
      idx,
      label: MONTH_LABELS[idx],
      approvedDays: 0,
      pendingDays: 0,
      totalDays: 0,
    }));
    for (const req of requests) {
      if (req.status === "rejected") continue;
      const monthCounts = countOverlapDaysByMonth(req.start_date, req.end_date, rhythmYear);
      for (let m = 0; m < 12; m++) {
        const d = monthCounts[m];
        if (d <= 0) continue;
        if (req.status === "pending") months[m].pendingDays += d;
        else months[m].approvedDays += d;
        months[m].totalDays += d;
      }
    }
    return months;
  }, [requests, rhythmYear]);

  const historyRequests = useMemo(() => {
    return requests.filter((req) => {
      if (req.status === "pending") return false;
      if (historyFilter !== "all" && req.status !== historyFilter) return false;
      if (activeMonthIdx !== null) {
        const monthCounts = countOverlapDaysByMonth(req.start_date, req.end_date, rhythmYear);
        if (monthCounts[activeMonthIdx] <= 0) return false;
      }
      return true;
    });
  }, [requests, historyFilter, activeMonthIdx, rhythmYear]);

  const latestVacationBalance = useMemo(() => {
    if (summary?.vacation_available_balance != null) {
      return Number(summary.vacation_available_balance);
    }
    const vacRow = requests.find(
      (r) => r.request_type === "vacation" && r.user_leave_balance != null
    );
    return vacRow?.user_leave_balance ?? user?.userLeaveBalance;
  }, [summary, requests, user?.userLeaveBalance]);

  const maxMonthDays = Math.max(5, ...monthlyRhythm.map((m) => m.totalDays));
  const balanceTone =
    latestVacationBalance == null
      ? "neutral"
      : latestVacationBalance <= 0
        ? "danger"
        : latestVacationBalance <= 5
          ? "warning"
          : "success";
  const remainingRatio =
    latestVacationBalance == null
      ? 0
      : Math.min(
          1,
          Math.max(0, latestVacationBalance / Math.max(BASELINE_ALLOWANCE, latestVacationBalance))
        );

  const handleOpenReject = (id: number) => {
    setRejectionReason("");
    setRejectingId(id);
  };

  const handleConfirmReject = () => {
    const trimmedReason = rejectionReason.trim();
    if (rejectingId != null && trimmedReason) {
      onReject(rejectingId, trimmedReason);
      setRejectingId(null);
      setRejectionReason("");
    }
  };

  const handleConfirmDelete = () => {
    if (deletingId != null && onDelete) {
      onDelete(deletingId);
      setDeletingId(null);
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent size="lg">
          <DialogHeader className="border-line-subtle border-b pb-4">
            <div className="flex flex-wrap items-start justify-between gap-3 pr-8">
              <div className="flex min-w-0 items-center gap-3">
                <div className="bg-primary/10 text-primary flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-semibold">
                  {user?.userFullName?.slice(0, 2).toUpperCase() || (
                    <UserIcon className="h-4 w-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <DialogTitle className="truncate text-base leading-tight font-semibold">
                    {user?.userFullName || "Employee Leave Records"}
                  </DialogTitle>
                  <DialogDescription className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs">
                    {user?.userName && <span className="font-mono">@{user.userName}</span>}
                    {user?.teamName && (
                      <>
                        {user.userName && <span aria-hidden="true">·</span>}
                        <span className="text-foreground font-mono font-semibold">
                          {user.teamName}
                        </span>
                      </>
                    )}
                    {!user?.userName && !user?.teamName && (
                      <span>Historical and pending leave requests</span>
                    )}
                  </DialogDescription>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {onStepEmployee && totalEmployees > 1 && currentIndex >= 0 && (
                  <TooltipProvider>
                    <div className="flex items-center gap-1">
                      <span className="text-muted-foreground mr-1 font-mono text-xs tabular-nums">
                        {currentIndex + 1}/{totalEmployees}
                      </span>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            size="icon"
                            variant="outline"
                            onClick={() => onStepEmployee(-1)}
                            disabled={currentIndex <= 0}
                            aria-label="Previous employee"
                          >
                            <ChevronLeft className="h-3.5 w-3.5" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>Previous employee (←)</TooltipContent>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            size="icon"
                            variant="outline"
                            onClick={() => onStepEmployee(1)}
                            disabled={currentIndex >= totalEmployees - 1}
                            aria-label="Next employee"
                          >
                            <ChevronRight className="h-3.5 w-3.5" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>Next employee (→)</TooltipContent>
                      </Tooltip>
                    </div>
                  </TooltipProvider>
                )}

                {latestVacationBalance != null && (
                  <div className="border-line-subtle bg-surface-sunken flex items-center gap-2 rounded-lg border px-2.5 py-1">
                    <span className="text-muted-foreground text-xs">Balance</span>
                    <span
                      className={cn(
                        "font-mono text-xs font-bold tabular-nums",
                        toneTextClass[balanceTone]
                      )}
                    >
                      {latestVacationBalance}d left
                    </span>
                    <SegmentedBar
                      className="h-1 w-12"
                      segments={[
                        {
                          key: "remaining",
                          value: Math.round(remainingRatio * 100),
                          className: cn("rounded-full", toneFillClass[balanceTone]),
                        },
                      ]}
                    />
                  </div>
                )}

                <div className="bg-surface-sunken border-line-subtle text-foreground inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs tabular-nums">
                  <span className="font-mono font-bold">{totalRequests}</span>
                  <span className="text-muted-foreground">
                    {totalRequests === 1 ? "req" : "reqs"} ·
                  </span>
                  <span className="font-mono font-bold">{totalDays}d</span>
                </div>
              </div>
            </div>
          </DialogHeader>

          <DialogBody className="space-y-4 py-4">
            {isLoading ? (
              <LoadingCard rows={4} className="min-h-[220px]" />
            ) : historyError || summaryError ? (
              <ErrorCard
                title="Failed to load leave records"
                message="Could not retrieve this employee's leave summary and history."
                onRetry={() => {
                  void refetchHistory();
                  void refetchSummary();
                }}
              />
            ) : requests.length === 0 ? (
              <div className="border-line-subtle bg-surface-sunken/40 rounded-xl border border-dashed py-12 text-center">
                <Calendar
                  className="text-muted-foreground mx-auto mb-2 h-8 w-8 opacity-50"
                  aria-hidden="true"
                />
                <p className="text-foreground text-sm font-medium">No leave records found</p>
                <p className="text-muted-foreground mt-1 text-xs">
                  This employee currently has no recorded leave submissions.
                </p>
              </div>
            ) : (
              <>
                {/* 12-Month Leave Rhythm Strip (current business year) */}
                <div className="border-line-subtle bg-surface-sunken/40 rounded-xl border p-3">
                  <div className="mb-2 flex items-center justify-between text-xs">
                    <span className="text-muted-foreground font-medium">
                      12-month leave rhythm ({rhythmYear})
                    </span>
                    {activeMonthIdx !== null ? (
                      <button
                        type="button"
                        onClick={() => setActiveMonthIdx(null)}
                        className="text-primary cursor-pointer text-xs font-medium hover:underline"
                      >
                        Showing {MONTH_LABELS[activeMonthIdx]} · Clear
                      </button>
                    ) : (
                      <span className="text-muted-foreground text-xs">
                        Click a month to filter history
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-12 gap-1">
                    {monthlyRhythm.map((m) => {
                      const isSelected = activeMonthIdx === m.idx;
                      const approvedH = Math.round((m.approvedDays / maxMonthDays) * 100);
                      const pendingH = Math.round((m.pendingDays / maxMonthDays) * 100);
                      return (
                        <button
                          key={m.label}
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => setActiveMonthIdx(isSelected ? null : m.idx)}
                          aria-label={`Filter by ${m.label} (${m.totalDays} days)`}
                          className={cn(
                            "flex cursor-pointer flex-col items-center gap-1 rounded-md p-1 transition-colors",
                            isSelected
                              ? "bg-primary/10 ring-primary/40 ring-1"
                              : "hover:bg-muted/70"
                          )}
                        >
                          <div className="bg-muted flex h-8 w-full flex-col justify-end overflow-hidden rounded-xs">
                            {pendingH > 0 && (
                              <div
                                style={{ height: `${Math.max(pendingH, 12)}%` }}
                                className={cn("w-full", toneFillClass.warning)}
                              />
                            )}
                            {approvedH > 0 && (
                              <div
                                style={{ height: `${Math.max(approvedH, 12)}%` }}
                                className={cn("w-full", toneFillClass.info)}
                              />
                            )}
                          </div>
                          <span className="text-muted-foreground font-mono text-xs">{m.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Pinned Awaiting Review Zone */}
                {pendingRequests.length > 0 && (
                  <section aria-label="Awaiting review" className="space-y-2">
                    <div className="flex items-center justify-between">
                      <h3
                        className={cn(
                          "inline-flex items-center gap-1.5 text-xs font-semibold",
                          toneTextClass.warning
                        )}
                      >
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                        Awaiting review ({pendingRequests.length})
                      </h3>
                    </div>

                    <div className="space-y-2">
                      {pendingRequests.map((req) => {
                        const reqDays = Number(req.days_requested) || 0;
                        const startStr = formatDateDDMMYYYY(req.start_date);
                        const endStr = formatDateDDMMYYYY(req.end_date);
                        const canDecide = currentUser?.id !== req.user;
                        const exceedsBalance =
                          req.request_type === "vacation" &&
                          latestVacationBalance != null &&
                          reqDays > latestVacationBalance;
                        const isRejecting = rejectingId === req.id;

                        return (
                          <div
                            key={req.id}
                            className="border-tone-warning-border bg-tone-warning-surface/35 rounded-xl border p-3.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-foreground inline-flex items-center gap-1.5 font-mono text-xs font-semibold tabular-nums">
                                  <span>{startStr}</span>
                                  <ArrowRight className="text-muted-foreground h-3 w-3" />
                                  <span>{endStr}</span>
                                </span>
                                <span className="text-foreground font-mono text-xs font-bold tabular-nums">
                                  · {leaveDaysLabel(req)} {reqDays === 1 ? "day" : "days"}
                                </span>
                                <TypeLabel request={req} />
                              </div>

                              <div className="flex items-center gap-1.5">
                                {canDecide && (
                                  <>
                                    <Button
                                      type="button"
                                      size="sm"
                                      disabled={isDecisionPending}
                                      aria-label={`Approve leave from ${startStr} to ${endStr}`}
                                      onClick={() => onApprove(req.id)}
                                      className="gap-1 px-2.5 text-xs"
                                    >
                                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                      Approve
                                    </Button>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      disabled={isDecisionPending}
                                      aria-label={`Reject leave from ${startStr} to ${endStr}`}
                                      onClick={() =>
                                        isRejecting
                                          ? setRejectingId(null)
                                          : handleOpenReject(req.id)
                                      }
                                      className="gap-1 px-2.5 text-xs"
                                    >
                                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                                      Reject
                                    </Button>
                                  </>
                                )}
                                {canDelete && onDelete && (
                                  <Button
                                    type="button"
                                    size="icon"
                                    variant="ghost"
                                    onClick={() => setDeletingId(req.id)}
                                    aria-label="Delete request"
                                    className="text-muted-foreground hover:text-destructive"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </Button>
                                )}
                              </div>
                            </div>

                            {req.reason && (
                              <p className="text-muted-foreground mt-1.5 text-xs">{req.reason}</p>
                            )}

                            {exceedsBalance && (
                              <div
                                className={cn(
                                  "mt-2 flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs",
                                  toneSurfaceClass.danger
                                )}
                              >
                                <AlertTriangle
                                  className="h-3.5 w-3.5 shrink-0"
                                  aria-hidden="true"
                                />
                                <span>
                                  Balance overdraft: requesting {reqDays}d with{" "}
                                  {latestVacationBalance}d remaining.
                                </span>
                              </div>
                            )}

                            {isRejecting && (
                              <div className="border-line-subtle bg-card mt-3 space-y-2 rounded-lg border p-3">
                                <div className="flex flex-wrap gap-1.5">
                                  {QUICK_REJECT_REASONS.map((preset) => (
                                    <button
                                      key={preset}
                                      type="button"
                                      onClick={() => setRejectionReason(preset)}
                                      className={cn(
                                        "cursor-pointer rounded-md border px-2 py-1 text-xs font-medium transition-colors",
                                        rejectionReason === preset
                                          ? "border-primary/40 bg-primary/10 text-primary"
                                          : "border-line-subtle bg-muted/60 text-muted-foreground hover:bg-muted"
                                      )}
                                    >
                                      {preset}
                                    </button>
                                  ))}
                                </div>
                                <div className="flex flex-col gap-2 sm:flex-row">
                                  <Input
                                    value={rejectionReason}
                                    onChange={(e) => setRejectionReason(e.target.value)}
                                    placeholder="Rejection reason..."
                                    aria-label="Rejection reason"
                                    className="text-xs"
                                  />
                                  <div className="flex shrink-0 items-center gap-1.5">
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="destructive"
                                      disabled={!rejectionReason.trim() || isDecisionPending}
                                      onClick={handleConfirmReject}
                                      className="text-xs"
                                    >
                                      Confirm Reject
                                    </Button>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="ghost"
                                      onClick={() => setRejectingId(null)}
                                      className="text-xs"
                                    >
                                      Cancel
                                    </Button>
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                {/* Flat divide-y History Section */}
                <section aria-label="Request history" className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-muted-foreground text-xs font-semibold">
                      History ({historyRequests.length})
                    </h3>
                    <div className="bg-muted inline-flex rounded-lg p-0.5 text-xs">
                      {(
                        [
                          { id: "all" as const, label: `All (${approvedCount + rejectedCount})` },
                          { id: "approved" as const, label: `Approved (${approvedCount})` },
                          { id: "rejected" as const, label: `Rejected (${rejectedCount})` },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          aria-pressed={historyFilter === tab.id}
                          onClick={() => setHistoryFilter(tab.id)}
                          className={cn(
                            "cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                            historyFilter === tab.id
                              ? "bg-card text-foreground shadow-xs"
                              : "text-muted-foreground hover:text-foreground"
                          )}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {historyRequests.length === 0 ? (
                    <p className="text-muted-foreground border-line-subtle rounded-lg border border-dashed py-6 text-center text-xs">
                      No historical requests match this filter.
                    </p>
                  ) : (
                    <div className="border-line-subtle divide-line-subtle divide-y rounded-xl border">
                      {historyRequests.map((req) => {
                        const reqDays = Number(req.days_requested) || 0;
                        return (
                          <div
                            key={req.id}
                            className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-foreground font-mono text-xs font-medium tabular-nums">
                                  {formatDateDDMMYYYY(req.start_date)} →{" "}
                                  {formatDateDDMMYYYY(req.end_date)}
                                </span>
                                <span className="text-muted-foreground font-mono text-xs tabular-nums">
                                  ({leaveDaysLabel(req)} {reqDays === 1 ? "day" : "days"})
                                </span>
                                <TypeLabel request={req} />
                              </div>
                              {req.reason && (
                                <p className="text-muted-foreground truncate text-xs">
                                  {req.reason}
                                </p>
                              )}
                              {req.status === "rejected" && req.rejection_reason && (
                                <p className={cn("text-xs", toneTextClass.danger)}>
                                  Rejected: {req.rejection_reason}
                                </p>
                              )}
                            </div>

                            <div className="flex shrink-0 items-center gap-2">
                              <StatusBadge
                                variant={req.status as StatusVariant}
                                appearance="plain"
                              />
                              {canDelete && onDelete && (
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="ghost"
                                  onClick={() => setDeletingId(req.id)}
                                  aria-label="Delete request"
                                  className="text-muted-foreground hover:text-destructive"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </>
            )}
          </DialogBody>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deletingId != null}
        onOpenChange={(isOpen) => !isOpen && setDeletingId(null)}
        title="Delete Leave Request"
        description={
          deletingRequest?.request_type === "vacation"
            ? "Delete this leave request? Its vacation balance will be restored."
            : `Delete this ${deletingRequest?.request_type_display || "leave"} request? It does not use a vacation balance.`
        }
        confirmLabel="Delete"
        variant="destructive"
        onConfirm={handleConfirmDelete}
      />
    </>
  );
};

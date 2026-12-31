import { Card } from "@/components/ui/card";
import { InitialsAvatar } from "@/components/ui/avatar";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StatusBadge } from "@/components/ui/StatusBadge";
import {
  TABLE_ACTIONS_CELL_CLASS,
  TABLE_ACTIONS_HEAD_CLASS,
  TABLE_BODY_CELL_CLASS,
  TABLE_BODY_DIVIDER_CLASS,
  TABLE_HEAD_CELL_CLASS,
  TABLE_HEAD_ROW_CLASS,
  TABLE_ROW_HOVER_CLASS,
} from "@/components/ui/tableStyles";
import { handleApiError } from "@/lib/error-handler";
import { formatDateTime } from "@/lib/date-format-utils";
import {
  buildPendingDecisionsCsv,
  canShowPmLeaveNote,
  computeRequestOverlaps,
  formatLeaveTypeLabel,
  formatShortDateRange,
  triggerCsvDownload,
  waitingDaysFromTimestamp,
} from "@/lib/pmLeaveUtils";
import { cn } from "@/lib/utils";
import { leaveService } from "@/services/leaveService";
import { pmMetricsService } from "@/services/pmMetricsService";
import type { PmLineManagerSummary, PmWorkspaceLeaveRow } from "@/services/pmWorkspaceService";
import type { LeaveRequest } from "@/types";
import { CardHeaderBand } from "@/components/ui/CardBands";

interface PmDecisionTableProps {
  requests: LeaveRequest[];
  totalCount: number;
  /** Rows on earlier server pages. */
  offset?: number;
  lineManagers: PmLineManagerSummary[];
  windowRows: PmWorkspaceLeaveRow[];
  todayIso: string;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  maxVisibleRows?: number;
  showViewAll?: boolean;
  showHeader?: boolean;
  /** Filter row under the header band. */
  toolbar?: React.ReactNode;
  /** Replaces the pending list, so the card and its toolbar stay mounted across views. */
  body?: React.ReactNode;
  title?: string;
  /** Cards at every width, for a drawer: the table is wider than the panel. */
  compact?: boolean;
  /** Paired team roster; enables "client: people with leave of assigned" chips. */
  roster?: ReadonlyArray<{ id: number; clients: string[] }>;
  /** Whether `windowRows` is real data; anything else must never read as "no overlaps". */
  overlapStatus?: "ready" | "loading" | "error";
  overlapWindow?: { from: string; to: string };
}

// The backend's 409s use `error` (already decided) or `detail` (status changed).
const conflictMessageOf = (err: unknown): string | null => {
  const res = (
    err as { response?: { status?: number; data?: { error?: unknown; detail?: unknown } } }
  )?.response;
  const message = res?.data?.error ?? res?.data?.detail;
  return res?.status === 409 && typeof message === "string" ? message : null;
};

const requestName = (row: LeaveRequest, lmMap: Map<number, PmLineManagerSummary>): string =>
  row.user_full_name || row.user_name || lmMap.get(row.user)?.name || `User #${row.user}`;

const formatDays = (days: number): string => `${days}d`;

export const PmDecisionTable: React.FC<PmDecisionTableProps> = ({
  requests,
  totalCount,
  offset = 0,
  lineManagers,
  windowRows,
  todayIso,
  isLoading,
  isError,
  onRetry,
  maxVisibleRows,
  showViewAll = false,
  showHeader = true,
  toolbar,
  body,
  title = "Waiting for your decision",
  compact = false,
  roster,
  overlapStatus = "ready",
  overlapWindow,
}) => {
  const overlapNotice =
    overlapStatus === "ready"
      ? null
      : overlapStatus === "error"
        ? "Overlaps unavailable"
        : "Checking overlaps…";
  const noticeFor = (row: LeaveRequest) =>
    overlapNotice ??
    (!overlapWindow || row.start_date < overlapWindow.from || row.end_date > overlapWindow.to
      ? "Overlaps unavailable"
      : null);
  const queryClient = useQueryClient();
  const sectionRef = useRef<HTMLDivElement>(null);
  const [decisionAnnouncement, setDecisionAnnouncement] = useState({ count: 0, message: "" });
  const announceDecision = (message: string) =>
    setDecisionAnnouncement((previous) => ({ count: previous.count + 1, message }));
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [rejectingId, setRejectingId] = useState<number | null>(null);
  const [rejectSurface, setRejectSurface] = useState<"table" | "cards">("table");
  const [rejectReason, setRejectReason] = useState("");
  const [rejectError, setRejectError] = useState<string | null>(null);
  const [activeRequestId, setActiveRequestId] = useState<number | null>(null);

  useEffect(() => {
    if (rejectingId !== null) {
      document.getElementById(`pm-reject-reason-${rejectSurface}-${rejectingId}`)?.focus();
    }
  }, [rejectingId, rejectSurface]);

  const lmMap = useMemo(() => {
    const map = new Map<number, PmLineManagerSummary>();
    for (const lm of lineManagers) map.set(lm.id, lm);
    return map;
  }, [lineManagers]);

  const slaQuery = useQuery({
    queryKey: ["pm", "sla"],
    queryFn: () => pmMetricsService.getSla(),
    // The screen itself says when this optional source is unavailable.
    meta: { silentError: true },
  });
  const dueById = useMemo(
    () =>
      new Map((slaQuery.data?.pending_leave_due ?? []).map((row) => [row.leave_request_id, row])),
    [slaQuery.data]
  );

  const invalidatePmData = () => {
    void queryClient.invalidateQueries({ queryKey: ["pm"] });
    void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
  };

  const approveMutation = useMutation({
    mutationFn: (id: number) => leaveService.approve(id, "pending"),
    onMutate: (id) => setActiveRequestId(id),
    onSuccess: () => {
      toast.success("Leave request approved.");
      announceDecision("Leave request approved.");
      sectionRef.current?.focus();
      setExpandedId(null);
      setRejectingId(null);
      invalidatePmData();
    },
    onError: (err) => {
      const conflict = conflictMessageOf(err);
      if (conflict) {
        toast.error(conflict);
        announceDecision(conflict);
        sectionRef.current?.focus();
        invalidatePmData();
        return;
      }
      handleApiError(err);
    },
    onSettled: () => setActiveRequestId(null),
  });

  const rejectMutation = useMutation({
    mutationFn: ({ id, reason }: { id: number; reason: string }) =>
      leaveService.reject(id, reason, "pending"),
    onMutate: ({ id }) => setActiveRequestId(id),
    onSuccess: () => {
      toast.success("Leave request rejected.");
      announceDecision("Leave request rejected.");
      sectionRef.current?.focus();
      setRejectingId(null);
      setRejectReason("");
      setRejectError(null);
      setExpandedId(null);
      invalidatePmData();
    },
    onError: (err) => {
      const conflict = conflictMessageOf(err);
      if (conflict) {
        toast.error(conflict);
        announceDecision(conflict);
        sectionRef.current?.focus();
        setRejectingId(null);
        setRejectReason("");
        invalidatePmData();
        return;
      }
      handleApiError(err);
    },
    onSettled: () => setActiveRequestId(null),
  });

  const { mutate: approveMutate, isPending: isApproving } = approveMutation;
  const { mutate: rejectMutate, isPending: isRejecting } = rejectMutation;
  const isBusy = isApproving || isRejecting;

  const visibleRows = maxVisibleRows !== undefined ? requests.slice(0, maxVisibleRows) : requests;

  const handleOpenReject = (id: number, surface: "table" | "cards") => {
    setRejectSurface(surface);
    setRejectingId(id);
    setRejectReason("");
    setRejectError(null);
  };

  const handleSubmitReject = (id: number) => {
    const trimmed = rejectReason.trim();
    if (!trimmed) {
      setRejectError("Enter a rejection reason before submitting.");
      return;
    }
    setRejectError(null);
    rejectMutate({ id, reason: trimmed });
  };

  const handleExportCsv = () => {
    const csv = buildPendingDecisionsCsv(
      requests,
      lmMap,
      todayIso,
      slaQuery.data?.pending_leave_due
    );
    triggerCsvDownload(
      `pm-pending-decisions-${requests.length}-of-${totalCount}-${todayIso}.csv`,
      csv
    );
  };

  const renderDueStatus = (row: LeaveRequest) => {
    const waitDays = waitingDaysFromTimestamp(row.submitted_at ?? row.created_at, todayIso);
    const due = dueById.get(row.id);
    const chip =
      "border inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-xs font-medium whitespace-nowrap tabular-nums";
    if (due) {
      if (due.due_status === "overdue") {
        return (
          <span
            className={cn(
              chip,
              "border-tone-danger-border bg-tone-danger-surface text-tone-danger-text"
            )}
          >
            <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
            Overdue · due {formatShortDateRange(due.due_on, due.due_on)}
          </span>
        );
      }
      if (due.due_status === "due_today") {
        return (
          <span
            className={cn(
              chip,
              "border-tone-warning-border bg-tone-warning-surface text-tone-warning-text"
            )}
          >
            <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
            Due today
          </span>
        );
      }
      return (
        <span className={cn(chip, "border-border bg-muted/40 text-muted-foreground")}>
          Due {formatShortDateRange(due.due_on, due.due_on)}
        </span>
      );
    }
    if (waitDays === null) {
      return <span className="text-muted-foreground font-mono text-xs">Unavailable</span>;
    }
    return (
      <span className={cn(chip, "border-border bg-muted/40 text-muted-foreground")}>
        {waitDays === 0 ? "Submitted today" : `${waitDays}d waiting`}
      </span>
    );
  };

  const renderDetails = (row: LeaveRequest) => {
    const overlapNotice = noticeFor(row);
    const lm = lmMap.get(row.user);
    const overlaps = computeRequestOverlaps(row, windowRows, lm?.clients ?? []);
    const balance = lm?.balance ?? null;
    const isVacation = row.request_type === "vacation";
    const showNote = canShowPmLeaveNote(row, todayIso);
    const submittedStamp = row.submitted_at ?? row.created_at;
    const awayUserIds = new Set(overlaps.teamOverlaps.map((ov) => ov.user_id));
    const clientChipLabel = (client: string) => {
      if (!roster) return client;
      const assigned = roster.filter((member) => member.clients.includes(client));
      if (assigned.length === 0) return client;
      const away = assigned.filter((member) => awayUserIds.has(member.id)).length;
      return `${client}: ${away} of ${assigned.length} with leave`;
    };

    return (
      <div className="bg-muted/40 border-border space-y-3 border-t px-4 py-3 text-sm">
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <p className="text-muted-foreground text-xs font-medium">Request note</p>
            <p className="text-foreground mt-0.5 break-words">
              {showNote ? row.reason?.trim() || "No note provided." : "Note unavailable."}
            </p>
          </div>
          <div>
            <p className="text-muted-foreground text-xs font-medium">
              Annual balance ({balance ? balance.year : "current"})
            </p>
            {balance ? (
              <p className="text-foreground mt-0.5 font-mono text-xs tabular-nums">
                {isVacation
                  ? `${balance.remaining}d left · pending days already reserved`
                  : `${balance.remaining}d annual left (unchanged by ${formatLeaveTypeLabel(row.request_type).toLowerCase()})`}
              </p>
            ) : (
              <p className="text-muted-foreground mt-0.5 text-xs">Balance unavailable</p>
            )}
          </div>
          <div>
            <p className="text-muted-foreground text-xs font-medium">Submitted</p>
            <p className="text-foreground mt-0.5 font-mono text-xs tabular-nums">
              {submittedStamp ? formatDateTime(submittedStamp) : "Unavailable"}
            </p>
          </div>
        </div>

        {overlapNotice && (
          <p role="status" className="text-muted-foreground text-xs">
            {overlapStatus === "error"
              ? "Team leave could not be loaded, so overlaps are unknown."
              : overlapNotice}
          </p>
        )}

        <div className={cn("grid gap-3 sm:grid-cols-2", overlapNotice && "hidden")}>
          <div>
            <p className="text-muted-foreground text-xs font-medium">
              Team overlaps ({overlaps.teamOverlaps.length})
            </p>
            {overlaps.teamOverlaps.length === 0 ? (
              <p className="text-muted-foreground mt-1 text-xs">No team leave recorded.</p>
            ) : (
              <ul className="mt-1 space-y-1">
                {overlaps.teamOverlaps.map((ov) => (
                  <li
                    key={ov.id}
                    className="flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <span className="min-w-0">
                      <span className="text-foreground font-medium">{ov.user_name}</span>
                      {ov.seniority && (
                        <span className="text-muted-foreground"> · {ov.seniority}</span>
                      )}
                      {ov.clients.length > 0 && (
                        <span className="text-muted-foreground block truncate text-xs">
                          {ov.clients.join(", ")}
                        </span>
                      )}
                    </span>
                    <span className="text-muted-foreground font-mono tabular-nums">
                      {formatShortDateRange(ov.start_date, ov.end_date)} ·{" "}
                      {ov.status === "pending" ? "Pending LM" : "Approved"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <p className="text-muted-foreground text-xs font-medium">
              Peer Line Manager overlaps ({overlaps.peerLmOverlaps.length})
            </p>
            {overlaps.peerLmOverlaps.length === 0 ? (
              <p className="text-muted-foreground mt-1 text-xs">No peer overlaps recorded.</p>
            ) : (
              <ul className="mt-1 space-y-1">
                {overlaps.peerLmOverlaps.map((ov) => (
                  <li
                    key={ov.id}
                    className="flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <span className="min-w-0">
                      <span className="text-foreground font-medium">{ov.user_name}</span>
                      {ov.seniority && (
                        <span className="text-muted-foreground"> · {ov.seniority}</span>
                      )}
                      {ov.clients.length > 0 && (
                        <span className="text-muted-foreground block truncate text-xs">
                          {ov.clients.join(", ")}
                        </span>
                      )}
                    </span>
                    <span className="text-muted-foreground font-mono tabular-nums">
                      {formatShortDateRange(ov.start_date, ov.end_date)} ·{" "}
                      {ov.status === "pending" ? "Pending" : "Approved"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {!overlapNotice && overlaps.affectedClients.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-muted-foreground text-xs font-medium">Clients:</span>
            {overlaps.affectedClients.map((client) => (
              <Badge key={client} variant="outline" className="text-xs font-normal">
                {clientChipLabel(client)}
              </Badge>
            ))}
          </div>
        )}
      </div>
    );
  };

  const renderRejectForm = (row: LeaveRequest, surface: "table" | "cards") => (
    <div className="bg-destructive/5 border-destructive/20 space-y-2 border-t px-4 py-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="flex-1 space-y-1">
          <Label htmlFor={`pm-reject-reason-${surface}-${row.id}`} className="font-medium">
            Rejection reason for {requestName(row, lmMap)}
          </Label>
          <Input
            id={`pm-reject-reason-${surface}-${row.id}`}
            value={rejectReason}
            onChange={(e) => {
              setRejectReason(e.target.value);
              if (rejectError) setRejectError(null);
            }}
            placeholder="Explain why this leave request is rejected"
          />
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="destructive"
            disabled={isBusy}
            onClick={() => handleSubmitReject(row.id)}
          >
            Confirm reject
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isBusy}
            onClick={() => {
              document.getElementById(`pm-reject-trigger-${surface}-${row.id}`)?.focus();
              setRejectingId(null);
              setRejectReason("");
              setRejectError(null);
            }}
          >
            Cancel
          </Button>
        </div>
      </div>
      {rejectError && (
        <p role="alert" className="text-tone-danger-text text-xs">
          {rejectError}
        </p>
      )}
    </div>
  );

  return (
    <Card
      role="region"
      ref={sectionRef}
      tabIndex={-1}
      aria-label={title}
      // shrink-0: inside a drawer's flex column the clipped card would collapse to a line.
      className="shrink-0 overflow-hidden"
    >
      <span className="sr-only" role="status">
        {decisionAnnouncement.message &&
          `Decision ${decisionAnnouncement.count}: ${decisionAnnouncement.message}`}
      </span>
      {showHeader && (
        <CardHeaderBand
          title={title}
          badge={
            <>
              <Badge variant="secondary" className="font-mono text-xs tabular-nums">
                {totalCount} pending
              </Badge>
              <span className="text-muted-foreground hidden text-xs sm:inline">
                · Line Manager leave requests only
              </span>
            </>
          }
          actions={
            <>
              {showViewAll && (
                <Link
                  to="/pm/leave"
                  className="text-primary focus-visible:ring-primary/40 inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium hover:underline focus-visible:ring-2 focus-visible:outline-none pointer-coarse:min-h-11"
                >
                  View all
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              )}
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-8 w-8 pointer-coarse:h-11 pointer-coarse:w-11"
                aria-label={`Export ${requests.length} of ${totalCount} pending decisions (CSV)`}
                disabled={requests.length === 0 || isLoading || isError}
                onClick={handleExportCsv}
              >
                <Download className="h-4 w-4" aria-hidden="true" />
              </Button>
            </>
          }
        />
      )}

      {toolbar}

      {body !== undefined ? (
        body
      ) : isLoading ? (
        <div className="space-y-3 p-5" aria-busy="true" aria-label="Loading pending leave requests">
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="bg-muted h-12 animate-pulse rounded-md" />
          ))}
        </div>
      ) : isError ? (
        <div className="p-4">
          <ErrorCard
            title="Could not load pending leave decisions"
            message="Please retry to fetch the latest Line Manager leave queue."
            onRetry={onRetry}
          />
        </div>
      ) : visibleRows.length === 0 ? (
        <div className="text-muted-foreground flex items-center justify-center gap-2 px-4 py-6 text-xs">
          <CheckCircle2 className="text-tone-success-text h-4 w-4 shrink-0" aria-hidden="true" />
          <p>No pending Line Manager leave requests require your decision.</p>
        </div>
      ) : (
        <div className="@container">
          {/* The card's width decides, not the screen's: the sidebar takes a varying share. */}
          <div className={cn("hidden overflow-x-auto", !compact && "@4xl:block")}>
            <table className="w-full text-sm">
              <thead>
                <tr className={TABLE_HEAD_ROW_CLASS}>
                  <th className={TABLE_HEAD_CELL_CLASS}>Line Manager</th>
                  <th className={TABLE_HEAD_CELL_CLASS}>Leave dates &amp; duration</th>
                  <th className={TABLE_HEAD_CELL_CLASS}>Due / status</th>
                  <th className={TABLE_HEAD_CELL_CLASS}>Coverage / overlap</th>
                  <th className={cn(TABLE_HEAD_CELL_CLASS, TABLE_ACTIONS_HEAD_CLASS)}>Actions</th>
                </tr>
              </thead>
              <tbody className={TABLE_BODY_DIVIDER_CLASS}>
                {visibleRows.map((row) => {
                  const lm = lmMap.get(row.user);
                  const displayName = requestName(row, lmMap);
                  const overlaps = computeRequestOverlaps(row, windowRows, lm?.clients ?? []);
                  const overlapNotice = noticeFor(row);
                  const isExpanded = expandedId === row.id;
                  const isRejectOpen = rejectingId === row.id;
                  const rowLabel = `${displayName}, ${formatShortDateRange(row.start_date, row.end_date)}`;
                  const balanceText = lm?.balance ? `${lm.balance.remaining}d left` : null;

                  return (
                    <React.Fragment key={row.id}>
                      <tr className={TABLE_ROW_HOVER_CLASS}>
                        <td className={TABLE_BODY_CELL_CLASS}>
                          <div className="flex items-center gap-2.5">
                            <InitialsAvatar name={displayName} />
                            <div className="min-w-0">
                              <p className="text-foreground font-medium">{displayName}</p>
                              <p className="text-muted-foreground text-xs">
                                {row.team_name ?? lm?.team_name ?? "No team assigned"}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className={TABLE_BODY_CELL_CLASS}>
                          <p className="text-foreground font-mono text-xs font-medium whitespace-nowrap tabular-nums">
                            {formatShortDateRange(row.start_date, row.end_date)}
                          </p>
                          <p className="text-muted-foreground text-xs whitespace-nowrap">
                            {formatDays(row.days_requested)}{" "}
                            {formatLeaveTypeLabel(row.request_type)}
                            {balanceText ? ` · ${balanceText}` : ""}
                          </p>
                        </td>
                        <td className={TABLE_BODY_CELL_CLASS}>{renderDueStatus(row)}</td>
                        <td className={TABLE_BODY_CELL_CLASS}>
                          <button
                            type="button"
                            aria-expanded={isExpanded}
                            onClick={() => setExpandedId(isExpanded ? null : row.id)}
                            className="border-border bg-muted/40 text-foreground hover:bg-accent focus-visible:ring-primary/40 inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:outline-none"
                          >
                            <span>
                              {overlapNotice ?? (
                                <>
                                  {overlaps.teamOverlaps.length} team overlap
                                  {overlaps.teamOverlaps.length === 1 ? "" : "s"}
                                  {overlaps.peerLmOverlaps.length > 0
                                    ? ` · +${overlaps.peerLmOverlaps.length} LM`
                                    : ""}
                                </>
                              )}
                            </span>
                            {isExpanded ? (
                              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                          </button>
                        </td>
                        <td className={cn(TABLE_BODY_CELL_CLASS, TABLE_ACTIONS_CELL_CLASS)}>
                          <div className="inline-flex items-center justify-end gap-2">
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              disabled={isBusy}
                              aria-label={`Approve leave for ${rowLabel}`}
                              onClick={() => approveMutate(row.id)}
                            >
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              {activeRequestId === row.id && isApproving ? "Approving…" : "Approve"}
                            </Button>
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              disabled={isBusy}
                              id={`pm-reject-trigger-table-${row.id}`}
                              aria-label={`Reject leave for ${rowLabel}`}
                              onClick={() => handleOpenReject(row.id, "table")}
                            >
                              <X className="h-3.5 w-3.5" aria-hidden="true" />
                              Reject
                            </Button>
                          </div>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr>
                          <td colSpan={5} className="p-0">
                            {renderDetails(row)}
                          </td>
                        </tr>
                      )}
                      {isRejectOpen && (
                        <tr>
                          <td colSpan={5} className="p-0">
                            {renderRejectForm(row, "table")}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className={cn("divide-line-subtle divide-y", !compact && "@4xl:hidden")}>
            {visibleRows.map((row) => {
              const lm = lmMap.get(row.user);
              const displayName = requestName(row, lmMap);
              const overlaps = computeRequestOverlaps(row, windowRows, lm?.clients ?? []);
              const overlapNotice = noticeFor(row);
              const isExpanded = expandedId === row.id;
              const isRejectOpen = rejectingId === row.id;
              const rowLabel = `${displayName}, ${formatShortDateRange(row.start_date, row.end_date)}`;

              return (
                <div key={row.id} className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-foreground truncate text-sm font-medium">{displayName}</p>
                      <p className="text-muted-foreground truncate text-xs">
                        {row.team_name ?? lm?.team_name ?? "No team assigned"}
                      </p>
                    </div>
                    <StatusBadge variant="pending" label="Pending" isCompact />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-foreground font-mono font-medium tabular-nums">
                      {formatShortDateRange(row.start_date, row.end_date)} ·{" "}
                      {formatDays(row.days_requested)} {formatLeaveTypeLabel(row.request_type)}
                      {lm?.balance ? ` · ${lm.balance.remaining}d left` : ""}
                    </span>
                    <span className="text-muted-foreground font-mono tabular-nums">
                      {renderDueStatus(row)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      onClick={() => setExpandedId(isExpanded ? null : row.id)}
                      className="border-border bg-muted/40 text-foreground inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium"
                    >
                      {overlapNotice ??
                        `${overlaps.teamOverlaps.length} overlap${overlaps.teamOverlaps.length === 1 ? "" : "s"}`}
                      {isExpanded ? (
                        <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="gap-1"
                      disabled={isBusy}
                      aria-label={`Approve leave for ${rowLabel}`}
                      onClick={() => approveMutate(row.id)}
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      Approve
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="gap-1"
                      disabled={isBusy}
                      id={`pm-reject-trigger-cards-${row.id}`}
                      aria-label={`Reject leave for ${rowLabel}`}
                      onClick={() => handleOpenReject(row.id, "cards")}
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                      Reject
                    </Button>
                  </div>
                  {isExpanded && renderDetails(row)}
                  {isRejectOpen && renderRejectForm(row, "cards")}
                </div>
              );
            })}
          </div>

          <div className="border-border text-muted-foreground flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2.5 text-xs sm:px-5">
            <span className="font-mono tabular-nums">
              Showing {offset + 1}–{offset + visibleRows.length} of {totalCount}
            </span>
            <span>Click overlap or details to inspect reason &amp; team leave</span>
          </div>
        </div>
      )}
    </Card>
  );
};

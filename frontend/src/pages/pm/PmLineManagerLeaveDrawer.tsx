import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { ErrorCard } from "@/components/ui/ErrorCard";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { currentBusinessDateISO, currentBusinessYear } from "@/lib/date-format-utils";
import { DetailDrawerHero } from "@/components/ui/DetailDrawer";
import { StatusBadge } from "@/components/ui/StatusBadge";
import {
  canShowPmLeaveNote,
  formatLeaveTypeLabel,
  formatShortDateRange,
  getInitials,
  shiftIsoDate,
} from "@/lib/pmLeaveUtils";
import { leaveService } from "@/services/leaveService";
import { pmWorkspaceService } from "@/services/pmWorkspaceService";
import type { PmLineManagerSummary } from "@/services/pmWorkspaceService";
import { PmDecisionTable } from "./PmDecisionTable";
import { PmLeaveBalanceHero } from "./PmLeaveBalanceHero";
import { PmUpcomingApprovedLeave } from "./PmUpcomingApprovedLeave";

export function PmLineManagerLeaveDrawer({
  manager,
  today = currentBusinessDateISO(),
  triggerLabel = "Leave history & balance",
}: {
  manager: PmLineManagerSummary;
  today?: string;
  triggerLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("all");
  const [requestType, setRequestType] = useState("all");
  const [year, setYear] = useState("all");
  const params = {
    user: manager.id,
    page,
    page_size: 20,
    ...(status !== "all" ? { status } : {}),
    ...(requestType !== "all" ? { request_type: requestType } : {}),
    ...(year !== "all" ? { year: Number(year) } : {}),
  };
  const currentYear = manager.balance?.year ?? currentBusinessYear();
  const history = useQuery({
    queryKey: ["pm", "leave", params],
    queryFn: () => leaveService.getPmRequests(params),
    enabled: open,
    placeholderData: (previous, previousQuery) => {
      const old = previousQuery?.queryKey[2] as typeof params | undefined;
      return old &&
        old.user === params.user &&
        old.status === params.status &&
        old.request_type === params.request_type &&
        old.year === params.year
        ? previous
        : undefined;
    },
  });
  const rows = (history.data?.results ?? []).filter((row) => row.user === manager.id);

  const pendingParams = { user: manager.id, status: "pending", page: 1, page_size: 50 };
  const pending = useQuery({
    queryKey: ["pm", "leave", pendingParams],
    queryFn: () => leaveService.getPmRequests(pendingParams),
    enabled: open,
  });
  const pendingRows = useMemo(
    () =>
      (pending.data?.results ?? []).filter(
        (row) => row.user === manager.id && row.status === "pending"
      ),
    [pending.data, manager.id]
  );
  const overlapWindow = useMemo(() => {
    if (pendingRows.length === 0) return null;
    let minStart = pendingRows[0].start_date;
    let maxEnd = pendingRows[0].end_date;
    for (const req of pendingRows) {
      if (req.start_date < minStart) minStart = req.start_date;
      if (req.end_date > maxEnd) maxEnd = req.end_date;
    }
    const maxEndCap = shiftIsoDate(minStart, 399);
    return { from: minStart, to: maxEnd > maxEndCap ? maxEndCap : maxEnd };
  }, [pendingRows]);
  const overlap = useQuery({
    queryKey: ["pm", "workspace", "leave", overlapWindow],
    queryFn: () => pmWorkspaceService.getLeaveWindow(overlapWindow!),
    enabled: open && Boolean(overlapWindow),
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setPage(1);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          {triggerLabel}
        </Button>
      </DialogTrigger>
      <DialogContent side="right" size="panel-lg">
        <div className="border-border border-b pb-4">
          <DetailDrawerHero
            name={manager.name}
            avatarText={getInitials(manager.name)}
            subtitle={[
              manager.team_name ?? "No team",
              `Leave history · ${manager.balance?.year ?? currentYear}`,
            ].join(" · ")}
          />
          <DialogTitle className="sr-only">{manager.name} · Leave history</DialogTitle>
          <DialogDescription className="sr-only">
            Full Line Manager leave history while currently paired.
          </DialogDescription>
        </div>
        <PmLeaveBalanceHero balance={manager.balance} />
        <PmDecisionTable
          requests={pendingRows}
          totalCount={pending.data?.count ?? pendingRows.length}
          lineManagers={[manager]}
          windowRows={overlap.data?.results ?? []}
          overlapWindow={overlap.data ?? overlapWindow ?? undefined}
          overlapStatus={
            overlapWindow === null
              ? "ready"
              : overlap.isError
                ? "error"
                : overlap.isPending
                  ? "loading"
                  : "ready"
          }
          todayIso={today}
          isLoading={pending.isLoading}
          isError={pending.isError}
          onRetry={() => void pending.refetch()}
          title="Pending your decision"
          compact
        />
        <section aria-label="Upcoming approved leave" className="space-y-2">
          <h3 className="text-foreground text-xs font-semibold">Upcoming approved leave</h3>
          <div className="border-border rounded-lg border">
            <PmUpcomingApprovedLeave
              managerId={manager.id}
              managerName={manager.name}
              today={today}
            />
          </div>
        </section>
        <p className="text-muted-foreground text-xs">
          Showing the full history while you are paired with {manager.name}.
        </p>
        <div className="flex flex-wrap gap-2">
          <Select
            name="History status"
            value={status}
            onValueChange={(value) => {
              setStatus(value);
              setPage(1);
            }}
          >
            <SelectTrigger aria-label="History status" className="w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="approved">Approved</SelectItem>
              <SelectItem value="rejected">Rejected</SelectItem>
              <SelectItem value="cancelled">Cancelled</SelectItem>
            </SelectContent>
          </Select>
          <Select
            name="History type"
            value={requestType}
            onValueChange={(value) => {
              setRequestType(value);
              setPage(1);
            }}
          >
            <SelectTrigger aria-label="History type" className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All types</SelectItem>
              <SelectItem value="vacation">Annual leave</SelectItem>
              <SelectItem value="sick">Sick leave</SelectItem>
              <SelectItem value="recovery_holiday">Recovery holiday</SelectItem>
            </SelectContent>
          </Select>
          <Select
            name="History year"
            value={year}
            onValueChange={(value) => {
              setYear(value);
              setPage(1);
            }}
          >
            <SelectTrigger aria-label="History year" className="w-28">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All years</SelectItem>
              {Array.from({ length: 7 }, (_, index) => currentYear + 1 - index).map((value) => (
                <SelectItem key={value} value={String(value)}>
                  {value}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {history.isLoading ? (
          <p role="status">Loading leave history…</p>
        ) : history.isError ? (
          <>
            <ErrorCard
              title="Leave history unavailable"
              message="Leave history could not be loaded."
              onRetry={() => void history.refetch()}
            />
            {page > 1 && (
              <Button variant="outline" onClick={() => setPage(1)}>
                Return to first page
              </Button>
            )}
          </>
        ) : history.data ? (
          <div className="space-y-3">
            <p className="text-muted-foreground text-xs">
              {history.isPlaceholderData
                ? `Loading page ${page}…`
                : `Page ${page} · ${history.data.count} requests`}
            </p>
            {rows.length ? (
              <ul className="divide-border border-border divide-y rounded-lg border">
                {rows.map((row) => (
                  <li key={row.id} className="space-y-1.5 p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-foreground font-mono font-medium tabular-nums">
                        {formatShortDateRange(row.start_date, row.end_date)}
                      </p>
                      <StatusBadge
                        variant={row.status}
                        label={
                          row.status === "approved"
                            ? "Approved"
                            : row.status === "rejected"
                              ? "Rejected"
                              : row.status === "cancelled"
                                ? "Cancelled"
                                : "Pending"
                        }
                        isCompact
                      />
                    </div>
                    <p className="text-muted-foreground">
                      {formatLeaveTypeLabel(row.request_type)} · {row.days_requested} day
                      {row.days_requested === 1 ? "" : "s"}
                    </p>
                    {canShowPmLeaveNote(row, today) && row.reason && (
                      <p className="border-border/60 bg-muted/30 text-foreground rounded-md border px-2.5 py-1.5 break-words">
                        {row.reason}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="border-border text-muted-foreground rounded-lg border border-dashed p-6 text-center text-xs">
                No leave requests recorded.
              </p>
            )}
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                aria-disabled={!history.data.previous || history.isPlaceholderData}
                onClick={() => {
                  if (history.data.previous && !history.isPlaceholderData)
                    setPage((value) => value - 1);
                }}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                aria-disabled={!history.data.next || history.isPlaceholderData}
                onClick={() => {
                  if (history.data.next && !history.isPlaceholderData)
                    setPage((value) => value + 1);
                }}
              >
                Next
              </Button>
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

import { useState } from "react";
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
import { DetailDrawerHero, DetailDrawerMetricCard } from "@/components/ui/DetailDrawer";
import { StatusBadge } from "@/components/ui/StatusBadge";
import {
  canShowPmLeaveNote,
  formatLeaveTypeLabel,
  formatShortDateRange,
  getInitials,
} from "@/lib/pmLeaveUtils";
import { leaveService } from "@/services/leaveService";
import type { PmLineManagerSummary } from "@/services/pmWorkspaceService";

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
        <section aria-label="Annual leave balance" className="grid grid-cols-3 gap-2.5">
          <DetailDrawerMetricCard
            label="Remaining"
            value={manager.balance ? `${manager.balance.remaining}d` : "—"}
            helper={`Year ${manager.balance?.year ?? currentYear}`}
          />
          <DetailDrawerMetricCard
            label="Used"
            value={manager.balance ? `${manager.balance.used}d` : "—"}
            helper="approved leave"
          />
          <DetailDrawerMetricCard
            label="Pending"
            value={manager.balance ? `${manager.balance.pending}d` : "—"}
            helper="reserved"
          />
        </section>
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

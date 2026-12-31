/** Every meeting a paired Line Manager shared with this PM. Read-only. */
import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowUpRight, ChevronRight, Download, Lock } from "lucide-react";
import { toast } from "sonner";
import {
  MeetingKindLabel,
  MeetingSignals,
  OpenActionsCell,
} from "@/components/meetings/meetingCells";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/DataTable";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { GlassCard } from "@/components/ui/GlassCard";
import { KpiStrip } from "@/components/ui/KpiStrip";
import { SegmentedSwitch } from "@/components/ui/SegmentedSwitch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { AppColumnDef } from "@/components/ui/tableTypes";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import { exportErrorMessage } from "@/lib/download";
import { triggerBlobDownload } from "@/lib/pmLeaveUtils";
import { pmScorecardService, type PmGovernanceRecord } from "@/services/pmScorecardService";
import { pmWorkspaceService } from "@/services/pmWorkspaceService";
import { PmRecordDetailDrawer } from "./PmRecordDetailDrawer";

const PAGE_SIZE = 10;
type Subtype = "all" | "one_on_one" | "team_meeting" | "tl_sync";
const SUBTYPES: { value: Subtype; label: string }[] = [
  { value: "all", label: "All" },
  { value: "one_on_one", label: "1-on-1" },
  { value: "team_meeting", label: "Squad" },
  { value: "tl_sync", label: "Manager" },
];

const columns: AppColumnDef<PmGovernanceRecord>[] = [
  {
    id: "date",
    header: "Date",
    size: 110,
    cell: ({ row }) => (
      <span className="font-mono text-xs whitespace-nowrap tabular-nums">
        {formatDateDDMMYYYY(row.original.recorded_date)}
      </span>
    ),
  },
  {
    id: "type",
    header: "Type",
    size: 150,
    cell: ({ row }) => <MeetingKindLabel kind={row.original.subtype} />,
  },
  {
    id: "subject",
    header: "Meeting",
    size: 260,
    meta: { flex: true },
    cell: ({ row }) => {
      const { subtype, person_name, team_name, line_manager_name } = row.original;
      const heading = subtype === "team_meeting" ? (team_name ?? "Squad meeting") : person_name;
      return (
        <div className="min-w-0">
          <p className="text-foreground truncate text-sm font-semibold">{heading}</p>
          <p className="text-muted-foreground truncate text-xs">{line_manager_name}</p>
        </div>
      );
    },
  },
  {
    id: "signals",
    header: "Signals",
    size: 150,
    cell: ({ row }) => <MeetingSignals signals={row.original.facts?.signals ?? []} />,
  },
  {
    id: "actions_open",
    header: "Open at last share",
    size: 150,
    cell: ({ row }) =>
      row.original.facts ? (
        <OpenActionsCell
          count={row.original.facts.open_actions}
          escalations={row.original.facts.escalations}
        />
      ) : (
        <span className="text-muted-foreground text-xs">—</span>
      ),
  },
  {
    id: "visibility",
    header: "Shared with you",
    size: 150,
    cell: ({ row }) => <Badge variant="outline">{row.original.status_label}</Badge>,
  },
  {
    id: "open",
    header: () => <span className="sr-only">Open</span>,
    size: 90,
    cell: () => (
      <span className="text-primary inline-flex items-center gap-0.5 text-xs font-semibold">
        Inspect
        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
      </span>
    ),
  },
];

export function PmMeetingsPage() {
  const [subtype, setSubtype] = useState<Subtype>("all");
  const [address, setAddress] = useSearchParams();
  const [manager, setManager] = useState(() => address.get("manager") ?? "all");
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<PmGovernanceRecord | null>(null);
  const focusRef = useDialogFocus(selected !== null);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  const lineManagerId = manager === "all" ? undefined : Number(manager);
  const managers = useQuery({
    queryKey: ["pm", "line-managers"],
    queryFn: pmWorkspaceService.getLineManagers,
  });
  const totals = useQuery({
    queryKey: ["pm", "meeting-totals", manager],
    queryFn: () => pmScorecardService.getMeetingTotals(lineManagerId),
    meta: { silentError: true },
  });
  const params = useMemo(
    () => ({
      type: "meeting" as const,
      page,
      page_size: PAGE_SIZE,
      ...(subtype === "all" ? {} : { subtype }),
      ...(lineManagerId ? { line_manager_id: lineManagerId } : {}),
      ...(debounced ? { search: debounced } : {}),
    }),
    [page, subtype, lineManagerId, debounced]
  );
  const records = useQuery({
    queryKey: ["pm", "scorecard", "records", params],
    queryFn: () => pmScorecardService.getRecords(params),
    placeholderData: keepPreviousData,
  });

  /** The meeting an alert links to; it is read again, so a lost right shows as one. */
  const linkedId = Number(address.get("meeting")) || null;
  const linked = useQuery({
    queryKey: ["pm", "linked-meeting", linkedId],
    queryFn: () => pmScorecardService.getRecordDetail("meeting", linkedId!),
    enabled: linkedId !== null,
    retry: false,
    meta: { silentError: true },
  });
  const opened = selected ?? (linkedId !== null ? (linked.data ?? null) : null);
  const close = () => {
    setSelected(null);
    if (linkedId === null) return;
    setAddress(
      (old) => {
        const next = new URLSearchParams(old);
        next.delete("meeting");
        return next;
      },
      { replace: true }
    );
  };

  const [exporting, setExporting] = useState(false);
  const exportWorkbook = async () => {
    setExporting(true);
    try {
      const filters = { ...params, page: undefined, page_size: undefined };
      const { blob, filename } = await pmScorecardService.exportRecords(filters);
      triggerBlobDownload(filename, blob);
    } catch (error) {
      toast.error(exportErrorMessage(error, "Could not export meetings. Please retry."));
    } finally {
      setExporting(false);
    }
  };
  const exportDisabled =
    exporting ||
    !records.data?.count ||
    records.isError ||
    records.isPlaceholderData ||
    search.trim() !== debounced;

  const figure = (value: number | undefined) => (value === undefined ? "—" : String(value));
  const restart =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setPage(1);
    };

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-foreground text-page-title font-bold tracking-tight">Meetings</h1>
          <p className="text-muted-foreground mt-0.5 text-xs">
            Minutes and notes your paired Line Managers shared with you.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={exportDisabled}
            onClick={() => void exportWorkbook()}
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {exporting ? "Exporting…" : "Export Excel"}
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to="/pm/scorecard">
              Open PM Scorecard
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </header>

      <p className="border-border bg-muted/40 text-muted-foreground flex items-start gap-2 rounded-lg border px-4 py-2.5 text-xs">
        <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        Read-only. Private notes are never shown. The Excel export includes the notes written for
        you.
      </p>

      {linked.isError && (
        <p role="alert" className="text-tone-danger-text text-sm">
          The meeting in that alert is not available to you.
        </p>
      )}

      <GlassCard className="overflow-hidden p-0">
        <KpiStrip
          embedded
          phoneColumns={2}
          ariaLabel="Shared meeting figures"
          items={[
            { id: "shared", label: "Shared minutes", value: figure(totals.data?.shared) },
            {
              id: "open",
              label: "Unfinished tasks",
              value: figure(totals.data?.open_actions),
              subtext: "At the last share",
            },
            {
              id: "escalations",
              label: "Flagged for you",
              value: figure(totals.data?.escalations),
              tone: totals.data?.escalations ? "danger" : "default",
            },
            { id: "notes", label: "Notes for you", value: figure(totals.data?.notes) },
          ]}
        />
        {(subtype !== "all" || debounced) && (
          <p className="text-muted-foreground px-4 pt-2 text-xs">
            Figures count every meeting type.
          </p>
        )}
        {records.isError && (
          <ErrorCard
            title="Meetings could not be loaded"
            message="Check your connection and try again."
            onRetry={() => void records.refetch()}
          />
        )}
        <DataTable
          embedded
          columns={columns}
          // The rows of the previous filter are not shown as this one's.
          data={records.isPlaceholderData ? [] : (records.data?.results ?? [])}
          getRowId={(record) => record.id}
          pageSize={PAGE_SIZE}
          enableSorting={false}
          onRowClick={setSelected}
          searchColumn="subject"
          searchPlaceholder="Search meetings or people..."
          server={{
            search,
            onSearchChange: restart(setSearch),
            page,
            total: records.data?.count ?? 0,
            onPageChange: setPage,
          }}
          emptyMessage={
            records.isError
              ? "No meetings to show"
              : records.isPending || records.isPlaceholderData
                ? "Loading meetings..."
                : debounced || subtype !== "all" || manager !== "all"
                  ? "No meetings match these filters"
                  : "Nothing has been shared with you yet"
          }
          toolbarActions={
            <div className="flex flex-wrap items-center gap-2">
              <SegmentedSwitch
                ariaLabel="Meeting type"
                options={SUBTYPES}
                value={subtype}
                onChange={restart(setSubtype)}
              />
              <Select value={manager} onValueChange={restart(setManager)}>
                <SelectTrigger className="w-52" aria-label="Filter by Line Manager">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Line Managers</SelectItem>
                  {(managers.data?.results ?? []).map((lm) => (
                    <SelectItem key={lm.id} value={String(lm.id)}>
                      {lm.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          }
          mobileCard={{
            title: "subject",
            // Not `actions`: a card swallows taps there, and "Inspect" is only a label.
            hero: "open",
            status: "visibility",
            meta: ["date", "type", "signals", "actions_open"],
          }}
        />
      </GlassCard>

      <PmRecordDetailDrawer
        record={opened}
        returnFocusRef={focusRef}
        onOpenChange={(open) => {
          if (!open) close();
        }}
      />
    </div>
  );
}

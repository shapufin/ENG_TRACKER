import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { History, NotebookPen, Play } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { UserAvatar } from "@/components/calendar/UserAvatar";
import { MeetingSignals, OpenActionsCell } from "@/components/meetings/meetingCells";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/Chip";
import { touchTarget } from "@/components/ui/controlSurface";
import { DataTable } from "@/components/ui/DataTable";
import type { DataTableCardSpec } from "@/components/ui/DataTableCards";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { KpiStrip, type KpiStripItem } from "@/components/ui/KpiStrip";
import type { AppColumnDef } from "@/components/ui/tableTypes";
import { usePermissions } from "@/context/PermissionContext";
import { useAuth } from "@/hooks/useAuth";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import { cn } from "@/lib/utils";
import { refreshAfterMeeting } from "../../hooks/refreshScorecard";
import { useMeetingPlans } from "../../hooks/useMeetingPlans";
import { meetingsService } from "../../services/meetingsService";
import { tlScorecardService } from "../../services/tlScorecardService";
import type { MeetingOverview } from "../../types/meetings";
import type { Meeting, MeetingKind } from "../../types/tlScorecard";
import { avatarSeed } from "../avatarSeed";
import { LoadingBlock } from "../LoadingBlock";
import { LogMeetingDialog } from "../LogMeetingDialog";
import { errorMessage } from "../records/errorMessage";
import { RECORD_CONFIGS } from "../records/recordKinds";
import { StateBadge } from "../records/StateBadge";
import { useRecordActions } from "../records/useRecordActions";
import { SCORECARD_CARD_CLASS } from "../scorecard/primitives";
import { meetingPlanLogDate } from "../team/meetingPlanMeta";
import { RecurringMeetings } from "../team/RecurringMeetings";
import { DueMeetings } from "./DueMeetings";
import { MEETING_SHORT } from "./meetingMeta";
import { OneOnOneSchedules } from "./OneOnOneSchedules";
import { StartMeetingDialog } from "./StartMeetingDialog";

const CONFIG = RECORD_CONFIGS.find((config) => config.key === "meetings")!;
// Squad meetings are listed on their own tab.
const FAMILIES: MeetingKind[] = ["one_on_one", "tl_sync"];

const COLUMNS: AppColumnDef<Meeting>[] = [
  {
    id: "occurred_on",
    accessorKey: "occurred_on",
    header: "Date",
    size: 110,
    meta: { priority: 1 },
    cell: ({ row }) => (
      <span className="whitespace-nowrap tabular-nums">
        {formatDateDDMMYYYY(row.original.occurred_on)}
      </span>
    ),
  },
  {
    id: "with",
    accessorFn: (row) => CONFIG.person(row),
    header: "With",
    size: 240,
    meta: { priority: 1, flex: true },
    cell: ({ row }) => {
      const name = CONFIG.person(row.original);
      return (
        <div className="flex min-w-0 items-center gap-2.5">
          <UserAvatar name={name} size="sm" colorSeed={avatarSeed(name)} />
          <span className="truncate font-medium">{name}</span>
        </div>
      );
    },
  },
  {
    id: "meeting_type",
    accessorFn: (row) => MEETING_SHORT[row.meeting_type],
    header: "Meeting",
    size: 130,
    meta: { priority: 2 },
    cell: ({ row }) => (
      <span>
        {MEETING_SHORT[row.original.meeting_type]}
        {row.original.onboarding_discussed && (
          <span className="text-muted-foreground"> · Onboarding</span>
        )}
      </span>
    ),
  },
  {
    id: "state",
    accessorFn: (row) => CONFIG.state(row).label,
    header: "Minutes",
    size: 170,
    meta: { priority: 1 },
    cell: ({ row }) => <StateBadge {...CONFIG.state(row.original)} />,
  },
];
const CARD: DataTableCardSpec = {
  title: "with",
  status: "state",
  meta: ["occurred_on", "meeting_type"],
};
const FIGURE_CARD: DataTableCardSpec = {
  ...CARD,
  meta: ["occurred_on", "meeting_type", "signals", "open_actions"],
};
const DASH = <span className="text-muted-foreground text-xs">—</span>;

const figureColumns = (rows: MeetingOverview["meetings"]): AppColumnDef<Meeting>[] => [
  {
    id: "signals",
    header: "Signals",
    size: 170,
    enableSorting: false,
    meta: { priority: 3 },
    cell: ({ row }) => {
      const figures = rows[String(row.original.id)];
      return figures ? <MeetingSignals signals={figures.signals} /> : DASH;
    },
  },
  {
    id: "open_actions",
    accessorFn: (row) => rows[String(row.id)]?.open_actions ?? -1,
    header: "Unfinished tasks",
    size: 140,
    meta: { priority: 2 },
    cell: ({ row }) => {
      const figures = rows[String(row.original.id)];
      return figures ? (
        <OpenActionsCell count={figures.open_actions} escalations={figures.escalations} />
      ) : (
        DASH
      );
    },
  },
];

const kpiItems = (totals: MeetingOverview["totals"]): KpiStripItem[] => [
  { id: "meetings", label: "Meetings held", value: String(totals.meetings) },
  {
    id: "actions",
    label: "Unfinished tasks",
    value: String(totals.open_actions),
  },
  { id: "shared", label: "Minutes shared", value: String(totals.shared) },
  {
    id: "escalations",
    label: "Flagged for PM",
    value: String(totals.escalations),
    tone: totals.escalations > 0 ? "warning" : "default",
  },
];

interface MeetingsTabProps {
  /** A Line Manager, or a Manager with direct reports. The API refuses everybody else. */
  canHold: boolean;
  /** A Line Manager: only they plan recurring squad and Manager meetings. */
  canPlan: boolean;
  onLog: () => void;
}

/** What is due, then every meeting in one table, then how often each one repeats. */
export const MeetingsTab: React.FC<MeetingsTabProps> = ({ canHold, canPlan, onLog }) => {
  const client = useQueryClient();
  const { user } = useAuth();
  const { isAdmin, isSuperuser } = usePermissions();
  const isStaff = isAdmin || isSuperuser;
  const [params, setParams] = useSearchParams();
  const family = FAMILIES.find((kind) => kind === params.get("family")) ?? null;
  const setFamily = (next: MeetingKind | null) =>
    setParams(
      (old) => {
        const changed = new URLSearchParams(old);
        if (next) changed.set("family", next);
        else changed.delete("family");
        return changed;
      },
      { replace: true }
    );
  const [starting, setStarting] = useState<"now" | "past" | null>(null);
  const [logFor, setLogFor] = useState<{ manager: number; dueOn: string } | null>(null);

  const meetings = useQuery({
    queryKey: ["tl-scorecard", "records", "meetings"],
    queryFn: CONFIG.fetch,
  });
  const members = useQuery({
    queryKey: ["tl-scorecard", "team-members", "self"],
    queryFn: async () => (await tlScorecardService.getTeamMembers()).data,
    enabled: canHold,
  });
  const plans = useMeetingPlans(canPlan);
  // Under "records", so whatever refreshes the list after a meeting refreshes these too.
  const overview = useQuery({
    queryKey: ["tl-scorecard", "records", "meeting-overview"],
    queryFn: meetingsService.overview,
    enabled: canHold,
    // Action items are edited on the meeting page: read again on the way back.
    staleTime: 0,
    meta: { silentError: true },
  });
  const columns = useMemo(() => {
    if (!canHold) return COLUMNS;
    const [minutes] = COLUMNS.slice(-1);
    return [...COLUMNS.slice(0, -1), ...figureColumns(overview.data?.meetings ?? {}), minutes];
  }, [canHold, overview.data]);
  const openerRef = useDialogFocus(starting !== null || logFor !== null);
  const logManager = useMutation({
    mutationFn: tlScorecardService.createMeeting,
    onSuccess: () => {
      toast.success("Meeting logged");
      refreshAfterMeeting(client);
    },
    onError: (error) => toast.error(errorMessage(error)),
    meta: { silentError: true },
  });

  const viewer = useMemo(
    () => ({ userId: user?.id ?? null, isStaff, canReview: isStaff }),
    [user?.id, isStaff]
  );
  const { view, dialogs } = useRecordActions(viewer);
  const rows = useMemo(
    () =>
      ((meetings.data ?? []) as Meeting[]).filter(
        (row) => row.meeting_type !== "team_meeting" && (!family || row.meeting_type === family)
      ),
    [meetings.data, family]
  );
  // The server's totals include squad meetings; this tab does not list them.
  const totals = useMemo(() => {
    if (!overview.data) return null;
    const squads = ((meetings.data ?? []) as Meeting[]).filter(
      // Only those the server counted: a squad meeting is held once it was shared or released.
      (row) =>
        row.meeting_type === "team_meeting" &&
        overview.data.meetings[String(row.id)] &&
        (row.shared_at || row.finalised_at)
    );
    return {
      ...overview.data.totals,
      meetings: overview.data.totals.meetings - squads.length,
      shared: overview.data.totals.shared - squads.length,
    };
  }, [overview.data, meetings.data]);

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-center gap-2">
        {canHold && (
          <>
            <Button
              type="button"
              size="control"
              className="max-sm:w-full"
              onClick={(event) => {
                openerRef.current = event.currentTarget;
                setStarting("now");
              }}
            >
              <Play className="mr-1.5 h-4 w-4" aria-hidden="true" />
              Start 1-on-1
            </Button>
            <Button
              type="button"
              variant="outline"
              size="control"
              className="max-sm:flex-1"
              onClick={(event) => {
                openerRef.current = event.currentTarget;
                setStarting("past");
              }}
            >
              <History className="mr-1.5 h-4 w-4" aria-hidden="true" />
              Enter a past 1-on-1
            </Button>
          </>
        )}
        <Button
          type="button"
          variant={canHold ? "ghost" : "outline"}
          size="control"
          onClick={onLog}
        >
          <NotebookPen className="mr-1.5 h-4 w-4" aria-hidden="true" />
          {canHold ? "Log Manager meeting" : "Log meeting"}
        </Button>
      </div>

      {canHold &&
        (members.isError || plans.isError ? (
          <ErrorCard
            title="Could not load what is due"
            message="Check your connection and try again."
            onRetry={() => {
              void members.refetch();
              if (canPlan) void plans.refetch();
            }}
          />
        ) : members.data && (plans.data || !canPlan) ? (
          <DueMeetings
            members={members.data}
            plans={plans.data ?? []}
            onLogManagerMeeting={(manager, dueOn) => {
              openerRef.current = document.activeElement as HTMLElement | null;
              setLogFor({ manager, dueOn });
            }}
          />
        ) : (
          <LoadingBlock label="Loading what is due…" className="h-32" />
        ))}

      <section aria-labelledby="all-meetings" className="space-y-3">
        <h2 id="all-meetings" className="text-base font-semibold tracking-tight">
          1-on-1s and Manager meetings
        </h2>
        {meetings.isError ? (
          <ErrorCard title="Could not load your meetings" onRetry={() => void meetings.refetch()} />
        ) : meetings.data ? (
          <div
            data-testid="meetings-list"
            className={cn(SCORECARD_CARD_CLASS, "overflow-hidden p-0")}
          >
            {totals && (
              <div className="border-line-subtle border-b">
                <KpiStrip embedded ariaLabel="Meeting figures" items={kpiItems(totals)} />
                <p className="text-muted-foreground px-5 pb-2 text-xs">
                  Task figures include squad meetings.
                </p>
              </div>
            )}
            <DataTable
              embedded
              columns={columns}
              data={rows}
              getRowId={(row) => String(row.id)}
              searchColumn="with"
              searchPlaceholder="Search by name"
              toolbarActions={
                <div role="group" aria-label="Meeting type" className="flex flex-wrap gap-1.5">
                  <Chip
                    pressed={family === null}
                    className={touchTarget}
                    onClick={() => setFamily(null)}
                  >
                    All
                  </Chip>
                  {FAMILIES.map((kind) => (
                    <Chip
                      key={kind}
                      pressed={family === kind}
                      className={touchTarget}
                      onClick={() => setFamily(kind)}
                    >
                      {MEETING_SHORT[kind]}
                    </Chip>
                  ))}
                </div>
              }
              onRowClick={(row) => view(CONFIG, row)}
              mobileCard={canHold ? FIGURE_CARD : CARD}
              emptyMessage="No meetings here yet."
            />
          </div>
        ) : (
          <LoadingBlock label="Loading your meetings…" className="h-48" />
        )}
      </section>

      {canHold && (
        <div className="grid items-start gap-7 xl:grid-cols-2">
          {members.data && members.data.length > 0 && <OneOnOneSchedules members={members.data} />}
          {canPlan && <RecurringMeetings />}
        </div>
      )}

      {dialogs}
      {starting && (
        <StartMeetingDialog
          past={starting === "past"}
          onOpenChange={(open) => !open && setStarting(null)}
        />
      )}
      {logFor && (
        <LogMeetingDialog
          open
          managerOnly
          onOpenChange={(open) => !open && setLogFor(null)}
          prefill={{
            counterparty: logFor.manager,
            occurredOn: meetingPlanLogDate({ next_due_on: logFor.dueOn }),
          }}
          onCreate={async (data) => {
            await logManager.mutateAsync(data);
          }}
        />
      )}
    </div>
  );
};

import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { History, NotebookPen, Play } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { UserAvatar } from "@/components/calendar/UserAvatar";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/Chip";
import { touchTarget } from "@/components/ui/controlSurface";
import { DataTable } from "@/components/ui/DataTable";
import type { DataTableCardSpec } from "@/components/ui/DataTableCards";
import { ErrorCard } from "@/components/ui/ErrorCard";
import type { AppColumnDef } from "@/components/ui/tableTypes";
import { usePermissions } from "@/context/PermissionContext";
import { useAuth } from "@/hooks/useAuth";
import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import { cn } from "@/lib/utils";
import { refreshAfterMeeting } from "../../hooks/refreshScorecard";
import { useMeetingPlans } from "../../hooks/useMeetingPlans";
import { tlScorecardService } from "../../services/tlScorecardService";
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
const FAMILIES: MeetingKind[] = ["one_on_one", "team_meeting", "tl_sync"];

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
      ((meetings.data ?? []) as Meeting[]).filter((row) => !family || row.meeting_type === family),
    [meetings.data, family]
  );

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-center gap-2">
        {canHold && (
          <>
            <Button
              type="button"
              size="control"
              className="max-sm:w-full"
              onClick={() => setStarting("now")}
            >
              <Play className="mr-1.5 h-4 w-4" aria-hidden="true" />
              Start meeting
            </Button>
            <Button
              type="button"
              variant="outline"
              size="control"
              className="max-sm:flex-1"
              onClick={() => setStarting("past")}
            >
              <History className="mr-1.5 h-4 w-4" aria-hidden="true" />
              Enter a past meeting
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
            onLogManagerMeeting={(manager, dueOn) => setLogFor({ manager, dueOn })}
          />
        ) : (
          <LoadingBlock label="Loading what is due…" className="h-32" />
        ))}

      <section aria-labelledby="all-meetings" className="space-y-3">
        <h2 id="all-meetings" className="text-base font-semibold tracking-tight">
          All meetings
        </h2>
        {meetings.isError ? (
          <ErrorCard title="Could not load your meetings" onRetry={() => void meetings.refetch()} />
        ) : meetings.data ? (
          <div className={cn(SCORECARD_CARD_CLASS, "overflow-hidden p-0 md:p-4")}>
            <DataTable
              embedded
              columns={COLUMNS}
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
              mobileCard={CARD}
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

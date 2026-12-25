import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { History, NotebookPen, Play } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { UserAvatar } from "@/components/calendar/UserAvatar";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/Chip";
import { DataTable } from "@/components/ui/DataTable";
import type { DataTableCardSpec } from "@/components/ui/DataTableCards";
import { ErrorCard } from "@/components/ui/ErrorCard";
import type { AppColumnDef } from "@/components/ui/tableTypes";
import { usePermissions } from "@/context/PermissionContext";
import { useAuth } from "@/hooks/useAuth";
import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import { cn } from "@/lib/utils";
import { tlScorecardService } from "../../services/tlScorecardService";
import type { Meeting, MeetingKind } from "../../types/tlScorecard";
import { avatarSeed } from "../avatarSeed";
import { LogMeetingDialog } from "../LogMeetingDialog";
import { errorMessage } from "../records/errorMessage";
import { RECORD_CONFIGS } from "../records/recordKinds";
import { StateBadge } from "../records/StateBadge";
import { useRecordActions } from "../records/useRecordActions";
import { SCORECARD_CARD_CLASS } from "../scorecard/primitives";
import { meetingPlanLogDate } from "../team/meetingPlanMeta";
import { RecurringMeetings } from "../team/RecurringMeetings";
import { DueMeetings } from "./DueMeetings";
import { OneOnOneSchedules } from "./OneOnOneSchedules";
import { StartMeetingDialog } from "./StartMeetingDialog";

const CONFIG = RECORD_CONFIGS.find((config) => config.key === "meetings")!;
const FAMILIES: { value: MeetingKind; label: string }[] = [
  { value: "one_on_one", label: "1:1" },
  { value: "team_meeting", label: "Squad" },
  { value: "tl_sync", label: "Manager" },
];
const FAMILY_LABEL = Object.fromEntries(FAMILIES.map(({ value, label }) => [value, label]));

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
    accessorFn: (row) => FAMILY_LABEL[row.meeting_type],
    header: "Meeting",
    size: 130,
    meta: { priority: 2 },
    cell: ({ row }) => (
      <span>
        {FAMILY_LABEL[row.original.meeting_type]}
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
  /** A Line Manager. Other leaders read their list and log with the old form. */
  canHold: boolean;
  onLog: () => void;
}

/** What is due, then every meeting in one table, then how often each one repeats. */
export const MeetingsTab: React.FC<MeetingsTabProps> = ({ canHold, onLog }) => {
  const client = useQueryClient();
  const { user } = useAuth();
  const { isAdmin, isSuperuser } = usePermissions();
  const isStaff = isAdmin || isSuperuser;
  const [params, setParams] = useSearchParams();
  const family = FAMILIES.find(({ value }) => value === params.get("family"))?.value ?? null;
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
  const plans = useQuery({
    queryKey: ["tl-scorecard", "meeting-plans"],
    queryFn: async () => (await tlScorecardService.listMeetingPlans()).data,
    enabled: canHold,
  });
  const logManager = useMutation({
    mutationFn: tlScorecardService.createMeeting,
    onSuccess: () => {
      toast.success("Meeting logged");
      for (const key of ["records", "scorecard", "meeting-plans"])
        void client.invalidateQueries({ queryKey: ["tl-scorecard", key] });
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
          Log meeting
        </Button>
      </div>

      {canHold &&
        (members.isError || plans.isError ? (
          <ErrorCard
            title="Could not load what is due"
            message="Check your connection and try again."
            onRetry={() => {
              void members.refetch();
              void plans.refetch();
            }}
          />
        ) : members.data && plans.data ? (
          <DueMeetings
            members={members.data}
            plans={plans.data}
            onLogManagerMeeting={(manager, dueOn) => setLogFor({ manager, dueOn })}
          />
        ) : (
          <div
            aria-busy="true"
            className="bg-muted/40 h-32 animate-pulse rounded-xl border motion-reduce:animate-none"
          >
            <span className="sr-only">Loading what is due…</span>
          </div>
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
                    className="pointer-coarse:min-h-11"
                    onClick={() => setFamily(null)}
                  >
                    All
                  </Chip>
                  {FAMILIES.map(({ value, label }) => (
                    <Chip
                      key={value}
                      pressed={family === value}
                      className="pointer-coarse:min-h-11"
                      onClick={() => setFamily(value)}
                    >
                      {label}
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
          <div
            aria-busy="true"
            className="bg-muted/40 h-48 animate-pulse rounded-xl border motion-reduce:animate-none"
          >
            <span className="sr-only">Loading your meetings…</span>
          </div>
        )}
      </section>

      {canHold && (
        <div className="grid items-start gap-7 xl:grid-cols-2">
          {members.data && members.data.length > 0 && <OneOnOneSchedules members={members.data} />}
          <RecurringMeetings scheduleOnly />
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
          onOpenChange={(open) => !open && setLogFor(null)}
          prefill={{
            meetingType: "tl_sync",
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

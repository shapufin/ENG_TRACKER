import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DetailDrawerHero, DetailDrawerMetricCard } from "@/components/ui/DetailDrawer";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { toneFillClass } from "@/components/ui/tone";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PmLeaveBalanceHero } from "./PmLeaveBalanceHero";
import {
  AVAILABILITY_MAX_WINDOW_DAYS,
  formatLeaveTypeLabel,
  formatShortDateRange,
  getInitials,
  getMonthRangeIso,
  shiftIsoDate,
} from "@/lib/pmLeaveUtils";
import { userSkillService } from "@/plugins/skills/services/skillsService";
import {
  pmWorkspaceService,
  type PmTeamMember,
  type PmWorkspaceLeaveRow,
} from "@/services/pmWorkspaceService";
import { PmEmployeeTicketsTab } from "./PmEmployeeTicketsTab";

const LEAVE_STATUS_LABELS = {
  approved: "Approved",
  rejected: "Rejected",
  cancelled: "Cancelled",
  pending: "Pending",
} as const;

/**
 * One year of leave plus what follows it, within the API's window. Starts earlier
 * only when the drawer was opened on a month the current year does not reach.
 */
function leaveWindowFor(today: string, focus?: { year: number; month: number }) {
  const window = (year: number) => {
    const from = `${year}-01-01`;
    return { from, to: shiftIsoDate(from, AVAILABILITY_MAX_WINDOW_DAYS - 1) };
  };
  const current = window(Number(today.slice(0, 4)));
  if (!focus) return current;
  const month = getMonthRangeIso(focus.year, focus.month);
  return month.from >= current.from && month.to <= current.to ? current : window(focus.year);
}

function LeaveList({
  title,
  rows,
  empty,
}: {
  title: string;
  rows: PmWorkspaceLeaveRow[];
  empty: string;
}) {
  return (
    <section aria-label={title} className="space-y-2">
      <h3 className="text-foreground text-xs font-semibold">{title}</h3>
      {rows.length ? (
        <ul className="divide-border border-border divide-y rounded-lg border">
          {rows.map((row) => (
            <li key={row.id} className="flex items-center justify-between gap-3 p-3 text-xs">
              <div className="min-w-0">
                <p className="text-foreground font-mono font-medium tabular-nums">
                  {formatShortDateRange(row.start_date, row.end_date)}
                </p>
                <p className="text-muted-foreground">
                  {formatLeaveTypeLabel(row.request_type)}
                  {row.days_counted ? ` · ${row.days_counted}d` : ""}
                </p>
              </div>
              <StatusBadge variant={row.status} label={LEAVE_STATUS_LABELS[row.status]} isCompact />
            </li>
          ))}
        </ul>
      ) : (
        <p className="border-border text-muted-foreground rounded-lg border border-dashed p-6 text-center text-xs">
          {empty}
        </p>
      )}
    </section>
  );
}

export function PmEmployeeDrawer({
  member,
  lookup,
  today,
  initialTab = "overview",
  initialLeaveMonth,
  triggerLabel,
}: (
  | { member: PmTeamMember; lookup?: never }
  | { member?: never; lookup: { id: number; name: string; managerId: number } }
) & {
  today: string;
  initialTab?: "overview" | "tickets" | "leave" | "skills";
  initialLeaveMonth?: { year: number; month: number };
  triggerLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<string>(initialTab);
  const [skillsPage, setSkillsPage] = useState(1);
  const memberId = member?.id ?? lookup!.id;
  const memberName = member?.name ?? lookup!.name;
  const roster = useQuery({
    queryKey: ["pm", "workspace", "line-managers", lookup?.managerId, "team"],
    queryFn: () => pmWorkspaceService.getLineManagerTeam(lookup!.managerId),
    enabled: open && Boolean(lookup),
  });
  const resolvedMember = member ?? roster.data?.results.find((item) => item.id === memberId);
  const leaveRange = leaveWindowFor(today, initialLeaveMonth);
  const leaveYear = leaveRange.from.slice(0, 4);
  const leave = useQuery({
    queryKey: ["pm", "workspace", "leave", leaveRange],
    queryFn: () => pmWorkspaceService.getLeaveWindow(leaveRange),
    enabled: open && Boolean(resolvedMember) && tab === "leave",
  });
  const skills = useQuery({
    queryKey: ["pm", "employee", memberId, "skills", skillsPage],
    queryFn: () => userSkillService.list({ user_id: memberId, page: skillsPage }),
    enabled: open && Boolean(resolvedMember) && tab === "skills",
    placeholderData: keepPreviousData,
  });
  // Upcoming always reads the current window, whichever month the drawer opened on.
  // Without a past or future focus both keys match, so it is one request.
  const currentRange = leaveWindowFor(today);
  const current = useQuery({
    queryKey: ["pm", "workspace", "leave", currentRange],
    queryFn: () => pmWorkspaceService.getLeaveWindow(currentRange),
    enabled: open && Boolean(resolvedMember) && tab === "leave",
  });
  const leaveRows = (leave.data?.results ?? []).filter((row) => row.user_id === memberId);
  const upcomingLeave = (current.data?.results ?? []).filter(
    (row) => row.user_id === memberId && row.end_date >= today
  );
  const yearLeave = leaveRows.filter(
    (row) => row.start_date <= `${leaveYear}-12-31` && row.end_date >= `${leaveYear}-01-01`
  );
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setSkillsPage(1);
      }}
    >
      <DialogTrigger asChild>
        {triggerLabel ? (
          <Button
            type="button"
            variant="link"
            className="h-auto gap-0.5 p-0 text-xs font-medium"
            aria-label={`${triggerLabel} ${memberName}`}
          >
            {triggerLabel}
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        ) : (
          <Button
            type="button"
            variant="link"
            className="text-foreground hover:text-primary h-auto p-0 font-medium"
          >
            {memberName}
          </Button>
        )}
      </DialogTrigger>
      <DialogContent side="right" size="panel-md">
        <DialogHeader>
          <DetailDrawerHero
            name={memberName}
            avatarText={getInitials(memberName)}
            subtitle={
              resolvedMember
                ? [resolvedMember.team_name ?? "No team", resolvedMember.seniority]
                    .filter(Boolean)
                    .join(" · ")
                : "Read-only team member details"
            }
            badges={
              resolvedMember ? (
                <Badge
                  variant="outline"
                  className={
                    resolvedMember.on_leave_today
                      ? "border-tone-warning-border bg-tone-warning-surface text-tone-warning-text text-xs"
                      : "border-tone-success-border bg-tone-success-surface text-tone-success-text text-xs"
                  }
                >
                  {resolvedMember.on_leave_today ? "On leave today" : "Working"}
                </Badge>
              ) : undefined
            }
          />
          <DialogTitle className="sr-only">{memberName}</DialogTitle>
          <DialogDescription className="sr-only">Read-only team member details</DialogDescription>
        </DialogHeader>
        {lookup && roster.isLoading ? (
          <DialogBody>
            <div className="space-y-2" role="status" aria-busy="true">
              <div className="bg-muted h-10 animate-pulse rounded-lg" />
              <div className="bg-muted h-24 animate-pulse rounded-lg" />
            </div>
          </DialogBody>
        ) : lookup && (roster.isError || !resolvedMember) ? (
          <DialogBody>
            <ErrorCard
              title="Employee unavailable"
              message="This employee could not be loaded from the current team."
              onRetry={() => void roster.refetch()}
            />
          </DialogBody>
        ) : resolvedMember ? (
          <Tabs
            className="flex min-h-0 flex-1 flex-col"
            value={tab}
            onValueChange={setTab}
            variant="underline"
            layoutId="pm-employee-drawer-tabs"
          >
            <TabsList className="w-full shrink-0">
              <TabsTrigger value="overview">Overview</TabsTrigger>
              <TabsTrigger value="tickets">Tickets</TabsTrigger>
              <TabsTrigger value="leave">Leave</TabsTrigger>
              <TabsTrigger value="skills">Skills</TabsTrigger>
            </TabsList>
            {/* Keyed: a newly selected tab starts at the top. */}
            <DialogBody key={tab}>
              <TabsContent value="overview" className="space-y-4 pt-3">
                <div className="grid grid-cols-2 gap-2.5">
                  <DetailDrawerMetricCard
                    label="Team"
                    value={resolvedMember.team_name ?? "—"}
                    helper={resolvedMember.seniority ?? "Team member"}
                  />
                  <DetailDrawerMetricCard
                    label="Annual balance"
                    value={
                      resolvedMember.balance ? `${resolvedMember.balance.remaining}d left` : "—"
                    }
                    helper={
                      resolvedMember.balance
                        ? `${resolvedMember.balance.used} used · ${resolvedMember.balance.pending} pending`
                        : "Unavailable"
                    }
                  />
                </div>
                <section className="space-y-2">
                  <h3 className="text-muted-foreground text-xs font-semibold">Assigned clients</h3>
                  {resolvedMember.clients.length ? (
                    <div className="flex flex-wrap gap-1.5">
                      {resolvedMember.clients.map((client) => (
                        <Badge key={client} variant="outline" className="text-xs font-normal">
                          {client}
                        </Badge>
                      ))}
                    </div>
                  ) : (
                    <p className="text-muted-foreground text-xs">None assigned.</p>
                  )}
                </section>
                {resolvedMember.techs.length > 0 && (
                  <section className="space-y-2">
                    <h3 className="text-muted-foreground text-xs font-semibold">Technologies</h3>
                    <div className="flex flex-wrap gap-1.5">
                      {resolvedMember.techs.map((tech) => (
                        <Badge key={tech} variant="secondary" className="text-xs font-normal">
                          {tech}
                        </Badge>
                      ))}
                    </div>
                  </section>
                )}
              </TabsContent>
              <TabsContent value="tickets" className="pt-3">
                <PmEmployeeTicketsTab
                  memberId={memberId}
                  memberName={resolvedMember.name}
                  today={today}
                />
              </TabsContent>
              <TabsContent value="leave" className="space-y-3 pt-3">
                {leave.isLoading || current.isLoading ? (
                  <div className="bg-muted h-28 animate-pulse rounded-lg" role="status" />
                ) : leave.isError || current.isError ? (
                  <ErrorCard
                    title="Leave unavailable"
                    message="Leave could not be loaded."
                    onRetry={() => {
                      void leave.refetch();
                      void current.refetch();
                    }}
                  />
                ) : (
                  <div className="space-y-4">
                    <PmLeaveBalanceHero balance={resolvedMember.balance} />
                    <LeaveList
                      title="Upcoming leave"
                      rows={upcomingLeave}
                      empty="No upcoming leave recorded."
                    />
                    <LeaveList
                      title={`Leave history · ${leaveYear}`}
                      rows={[...yearLeave].reverse()}
                      empty={`No recorded leave in ${leaveYear}.`}
                    />
                  </div>
                )}
              </TabsContent>
              <TabsContent value="skills" className="space-y-3 pt-3">
                {skills.isLoading ? (
                  <div className="bg-muted h-28 animate-pulse rounded-lg" role="status" />
                ) : skills.isError ? (
                  <>
                    <ErrorCard
                      title="Skills unavailable"
                      message="Skills could not be loaded."
                      onRetry={() => void skills.refetch()}
                    />
                    {skillsPage > 1 && (
                      <Button variant="outline" size="sm" onClick={() => setSkillsPage(1)}>
                        Return to first skills page
                      </Button>
                    )}
                  </>
                ) : skills.data?.results.length ? (
                  <div className="space-y-3">
                    <div className="border-border border-b pb-3">
                      <h3 className="text-foreground text-sm font-semibold">Skill proficiency</h3>
                      <p className="text-muted-foreground mt-1 text-xs">
                        Recorded ratings on a five-point scale, shown by page.
                      </p>
                    </div>
                    <p className="text-muted-foreground font-mono text-xs tabular-nums">
                      {skills.isPlaceholderData
                        ? `Loading page ${skillsPage}…`
                        : `Page ${skillsPage} · ${skills.data.count} ratings`}
                    </p>
                    {!skills.isPlaceholderData && (
                      <p className="text-foreground text-xs font-medium tabular-nums">
                        Page average{" "}
                        {(
                          skills.data.results.reduce((sum, skill) => sum + skill.level, 0) /
                          skills.data.results.length
                        ).toFixed(1)}
                        /5
                      </p>
                    )}
                    <ul className="divide-border border-border divide-y rounded-lg border">
                      {skills.data.results.map((skill) => (
                        <li key={skill.id} className="space-y-2 px-3 py-3 text-xs">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-foreground font-medium break-words">
                                {skill.skill_name ?? "Skill"}
                              </p>
                              {skill.category_name && (
                                <p className="text-muted-foreground mt-0.5">
                                  {skill.category_name}
                                </p>
                              )}
                            </div>
                            <Badge
                              variant={skill.level >= 4 ? "default" : "secondary"}
                              className="shrink-0 font-mono tabular-nums"
                            >
                              {skill.level}/5
                            </Badge>
                          </div>
                          <div
                            role="progressbar"
                            aria-label={`${skill.skill_name ?? "Skill"} proficiency`}
                            aria-valuemin={0}
                            aria-valuemax={5}
                            aria-valuenow={skill.level}
                            className="bg-muted h-2 overflow-hidden rounded-full"
                          >
                            <div
                              className={`${toneFillClass.info} h-full rounded-full`}
                              style={{ width: `${Math.min(100, Math.max(0, skill.level * 20))}%` }}
                            />
                          </div>
                        </li>
                      ))}
                    </ul>
                    <div className="flex justify-end gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        aria-label="Previous skills page"
                        aria-disabled={!skills.data.previous || skills.isPlaceholderData}
                        onClick={() => {
                          if (skills.data.previous && !skills.isPlaceholderData)
                            setSkillsPage((page) => page - 1);
                        }}
                      >
                        Previous
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        aria-label="Next skills page"
                        aria-disabled={!skills.data.next || skills.isPlaceholderData}
                        onClick={() => {
                          if (skills.data.next && !skills.isPlaceholderData)
                            setSkillsPage((page) => page + 1);
                        }}
                      >
                        Next
                      </Button>
                    </div>
                  </div>
                ) : (
                  <p className="border-border text-muted-foreground rounded-lg border border-dashed p-6 text-center text-xs">
                    No skills recorded.
                  </p>
                )}
              </TabsContent>
            </DialogBody>
          </Tabs>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

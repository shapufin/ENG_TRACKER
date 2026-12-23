import { useState } from "react";
import { Link } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DetailDrawerHero, DetailDrawerMetricCard } from "@/components/ui/DetailDrawer";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { toneFillClass } from "@/components/ui/tone";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  formatLeaveTypeLabel,
  formatShortDateRange,
  getInitials,
  getMonthRangeIso,
  shiftIsoDate,
} from "@/lib/pmLeaveUtils";
import { userSkillService } from "@/plugins/skills/services/skillsService";
import { ticketKPIService } from "@/plugins/ticket_kpi/services/ticketKPIService";
import { pmMetricsService } from "@/services/pmMetricsService";
import { pmWorkspaceService, type PmTeamMember } from "@/services/pmWorkspaceService";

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
  const [year, month] = today.split("-").map(Number);
  const range = getMonthRangeIso(year, month - 1);
  const leaveRange = initialLeaveMonth
    ? getMonthRangeIso(initialLeaveMonth.year, initialLeaveMonth.month)
    : range;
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
  const tickets = useQuery({
    queryKey: ["pm", "employee", memberId, "tickets", range.from],
    queryFn: async () => (await ticketKPIService.getMonthlySummary(range.from, memberId)).data,
    enabled: open && Boolean(resolvedMember) && tab === "tickets",
  });
  const pmTickets = useQuery({
    queryKey: ["pm", "tickets"],
    queryFn: () => pmMetricsService.getTickets(),
    // The screen itself says when this optional source is unavailable.
    meta: { silentError: true },
    enabled: open && Boolean(resolvedMember) && tab === "tickets",
  });
  const ticketWindow = pmTickets.data?.employees.find((row) => row.id === memberId);
  const canOpenPerformance = pmTickets.data?.employees.some((row) => row.id === memberId) ?? false;
  const daily = ticketWindow?.daily ?? null;
  const dailyTotal = daily?.reduce((sum, count) => sum + count, 0) ?? 0;
  const dailyMax = daily ? Math.max(0, ...daily) : 0;
  const busiestIndex = daily && dailyMax > 0 ? daily.indexOf(dailyMax) : -1;
  const busiestDate =
    busiestIndex >= 0 && pmTickets.data ? shiftIsoDate(pmTickets.data.from, busiestIndex) : null;
  const leaveRows = (leave.data?.results ?? []).filter((row) => row.user_id === memberId);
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
        <div className="border-border border-b pb-4">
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
        </div>
        {lookup && roster.isLoading ? (
          <div className="space-y-2 py-4" role="status" aria-busy="true">
            <div className="bg-muted h-10 animate-pulse rounded-lg" />
            <div className="bg-muted h-24 animate-pulse rounded-lg" />
          </div>
        ) : lookup && (roster.isError || !resolvedMember) ? (
          <ErrorCard
            title="Employee unavailable"
            message="This employee could not be loaded from the current team."
            onRetry={() => void roster.refetch()}
          />
        ) : resolvedMember ? (
          <Tabs
            value={tab}
            onValueChange={setTab}
            variant="underline"
            layoutId="pm-employee-drawer-tabs"
          >
            <TabsList className="w-full">
              <TabsTrigger value="overview">Overview</TabsTrigger>
              <TabsTrigger value="tickets">Tickets</TabsTrigger>
              <TabsTrigger value="leave">Leave</TabsTrigger>
              <TabsTrigger value="skills">Skills</TabsTrigger>
            </TabsList>
            <TabsContent value="overview" className="space-y-4 pt-3">
              <div className="grid grid-cols-2 gap-2.5">
                <DetailDrawerMetricCard
                  label="Team"
                  value={resolvedMember.team_name ?? "—"}
                  helper={resolvedMember.seniority ?? "Team member"}
                />
                <DetailDrawerMetricCard
                  label="Annual balance"
                  value={resolvedMember.balance ? `${resolvedMember.balance.remaining}d left` : "—"}
                  helper={
                    resolvedMember.balance
                      ? `${resolvedMember.balance.used} used · ${resolvedMember.balance.pending} pending`
                      : "Unavailable"
                  }
                />
              </div>
              <section className="space-y-2">
                <h3 className="text-muted-foreground text-xs font-semibold tracking-wider uppercase">
                  Assigned clients
                </h3>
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
                  <h3 className="text-muted-foreground text-xs font-semibold tracking-wider uppercase">
                    Technologies
                  </h3>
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
            <TabsContent value="tickets" className="space-y-3 pt-3">
              {tickets.isLoading ? (
                <div className="bg-muted h-24 animate-pulse rounded-lg" role="status" />
              ) : tickets.isError ? (
                <ErrorCard
                  title="Tickets unavailable"
                  message="Ticket metrics could not be loaded."
                  onRetry={() => void tickets.refetch()}
                />
              ) : tickets.data?.has_data === false ? (
                <p className="border-border text-muted-foreground rounded-lg border border-dashed p-6 text-center text-xs">
                  No ticket data for this month.
                </p>
              ) : tickets.data ? (
                <div className="grid grid-cols-3 gap-2.5">
                  <DetailDrawerMetricCard
                    label="Total"
                    value={String(tickets.data.total_tickets)}
                    helper="this month"
                  />
                  <DetailDrawerMetricCard
                    label="Closed"
                    value={String(tickets.data.closed_tickets)}
                    helper="resolved"
                  />
                  <DetailDrawerMetricCard
                    label="Open"
                    value={String(tickets.data.open_tickets)}
                    helper="in progress"
                  />
                </div>
              ) : null}
              {pmTickets.isLoading ? (
                <div className="bg-muted h-20 animate-pulse rounded-lg" role="status" />
              ) : pmTickets.isError ? (
                <ErrorCard
                  title="Last 30 days unavailable"
                  message="The last-30-days ticket summary could not be loaded."
                  onRetry={() => void pmTickets.refetch()}
                />
              ) : ticketWindow ? (
                <section aria-label="Last 30 days" className="space-y-2">
                  <h3 className="text-muted-foreground text-xs font-semibold tracking-wider uppercase">
                    Last 30 days
                  </h3>
                  {ticketWindow.resolved === null ? (
                    <p className="border-border text-muted-foreground rounded-lg border border-dashed p-4 text-center text-xs">
                      No ticket upload in the last 30 days
                    </p>
                  ) : (
                    <>
                      <div className="grid grid-cols-2 gap-2.5">
                        <DetailDrawerMetricCard
                          label="Closed"
                          value={String(ticketWindow.resolved)}
                          helper="last 30 days"
                        />
                        <DetailDrawerMetricCard
                          label="SLA breaches"
                          value={
                            ticketWindow.sla_breaches === null
                              ? "SLA unknown"
                              : String(ticketWindow.sla_breaches)
                          }
                          helper="last 30 days"
                        />
                      </div>
                      {daily && daily.length > 0 && (
                        <div className="space-y-1">
                          <div aria-hidden="true" className="flex h-14 items-end gap-0.5">
                            {daily.map((count, index) => (
                              <div
                                key={index}
                                className={`${toneFillClass.info} w-full rounded-t-sm`}
                                style={{
                                  height:
                                    count > 0
                                      ? `${Math.max(10, (count / Math.max(1, dailyMax)) * 100)}%`
                                      : "0%",
                                }}
                              />
                            ))}
                          </div>
                          <p className="sr-only">
                            {`Last 30 days: ${dailyTotal} closed tickets.`}
                            {busiestDate
                              ? ` Busiest day ${busiestDate} with ${dailyMax} closed.`
                              : ""}
                          </p>
                        </div>
                      )}
                      {ticketWindow.missing_months.length > 0 && (
                        <p className="text-muted-foreground text-xs">
                          No upload for {ticketWindow.missing_months.join(", ")}
                        </p>
                      )}
                      {(ticketWindow.closed_without_date ?? 0) > 0 && (
                        <p className="text-muted-foreground text-xs">
                          {ticketWindow.closed_without_date} closed tickets have no closing time
                        </p>
                      )}
                    </>
                  )}
                  {canOpenPerformance && (
                    <Link
                      to={`/ticket-kpi/dashboard?user_id=${memberId}&month=${today.slice(0, 7)}`}
                      state={{ memberName: resolvedMember?.name }}
                      className="text-primary inline-flex items-center gap-1 text-xs font-medium hover:underline"
                    >
                      Open full performance
                      <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  )}
                </section>
              ) : null}
            </TabsContent>
            <TabsContent value="leave" className="space-y-3 pt-3">
              {leave.isLoading ? (
                <div className="bg-muted h-28 animate-pulse rounded-lg" role="status" />
              ) : leave.isError ? (
                <ErrorCard
                  title="Leave unavailable"
                  message="Leave could not be loaded."
                  onRetry={() => void leave.refetch()}
                />
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-muted-foreground font-mono tabular-nums">
                      {leaveRange.from.slice(0, 7)} · read-only
                    </span>
                    {resolvedMember.balance && (
                      <span className="text-foreground font-mono font-medium tabular-nums">
                        {resolvedMember.balance.remaining}d left ({resolvedMember.balance.year})
                      </span>
                    )}
                  </div>
                  {leaveRows.length ? (
                    <ul className="divide-border border-border divide-y rounded-lg border">
                      {leaveRows.map((row) => (
                        <li
                          key={row.id}
                          className="flex items-center justify-between gap-3 p-3 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="text-foreground font-mono font-medium tabular-nums">
                              {formatShortDateRange(row.start_date, row.end_date)}
                            </p>
                            <p className="text-muted-foreground">
                              {formatLeaveTypeLabel(row.request_type)}
                              {row.days_counted ? ` · ${row.days_counted}d` : ""}
                            </p>
                          </div>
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
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="border-border text-muted-foreground rounded-lg border border-dashed p-6 text-center text-xs">
                      No recorded leave this month.
                    </p>
                  )}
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
                              <p className="text-muted-foreground mt-0.5">{skill.category_name}</p>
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
          </Tabs>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

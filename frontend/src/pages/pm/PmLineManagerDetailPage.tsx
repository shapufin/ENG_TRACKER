import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Clock,
  Download,
  FileText,
  GraduationCap,
  Lock,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Button } from "@/components/ui/button";
import { SearchField } from "@/components/ui/SearchField";
import { SegmentedSwitch } from "@/components/ui/SegmentedSwitch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  TABLE_BODY_CELL_CLASS,
  TABLE_BODY_DIVIDER_CLASS,
  TABLE_HEAD_CELL_CLASS,
  TABLE_HEAD_ROW_CLASS,
  TABLE_ROW_HOVER_CLASS,
} from "@/components/ui/tableStyles";
import { cn } from "@/lib/utils";
import { currentBusinessDateISO } from "@/lib/date-format-utils";
import {
  buildTeamAvailabilityCsv,
  formatLeaveTypeLabel,
  formatShortDateRange,
  getInitials,
  getMonthRangeIso,
  shiftYearMonth,
  triggerCsvDownload,
} from "@/lib/pmLeaveUtils";
import { pmWorkspaceService } from "@/services/pmWorkspaceService";
import { leaveService } from "@/services/leaveService";
import { matrixService } from "@/plugins/skills/services/skillsService";
import type { TeamMatrixRow } from "@/plugins/skills/types/skills";
import { PmTeamLeaveTimeline } from "./PmTeamLeaveTimeline";
import { PmEmployeeDrawer } from "./PmEmployeeDrawer";
import { PmDecisionTable } from "./PmDecisionTable";
import { PmUpcomingApprovedLeave } from "./PmUpcomingApprovedLeave";
import { PmLineManagerLeaveDrawer } from "./PmLineManagerLeaveDrawer";
import { PmOvertimeStandbyTab } from "./PmOvertimeStandbyTab";
import { PmSlaChartCard } from "./PmSlaChartCard";
import { loadLatestSharedNote } from "./pmLatestSharedNote";

async function loadSkillsMatrix(managerId: number): Promise<TeamMatrixRow[]> {
  const rows = new Map<number, TeamMatrixRow>();
  for (const filters of [{ albanian_tl: managerId }, { italian_tl: managerId }]) {
    const seen = new Set<string>();
    let page = 1;
    for (;;) {
      const result = await matrixService.matrix({ ...filters, page, page_size: 100 });
      for (const row of result.results) rows.set(row.user_id, row);
      if (!result.next) break;
      if (seen.has(result.next) || result.results.length === 0)
        throw new Error("Skills pagination did not advance");
      seen.add(result.next);
      page += 1;
    }
  }
  return Array.from(rows.values());
}

export function PmLineManagerDetailPage() {
  const { managerId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const fromAvailability = (location.state as { from?: string } | null)?.from === "availability";
  const id = Number(managerId);
  const validId = Number.isSafeInteger(id) && id > 0;
  const [tab, setTab] = useState("team");
  const [teamSearch, setTeamSearch] = useState("");
  const [teamStatusFilter, setTeamStatusFilter] = useState("all");
  const [teamSeniorityFilter, setTeamSeniorityFilter] = useState("all");
  const [leaveView, setLeaveView] = useState<"timeline" | "list">("timeline");
  const [leaveSearch, setLeaveSearch] = useState("");
  const [leaveStatus, setLeaveStatus] = useState("all");
  const [leaveClient, setLeaveClient] = useState("all");
  const previousManagerId = useRef(id);
  useEffect(() => {
    if (previousManagerId.current !== id) {
      previousManagerId.current = id;
      setTeamSearch("");
      setTeamStatusFilter("all");
      setTeamSeniorityFilter("all");
      setLeaveSearch("");
      setLeaveStatus("all");
      setLeaveClient("all");
    }
  }, [id]);
  const [selectedMonth, setSelectedMonth] = useState<{ year: number; month: number } | null>(null);
  const managers = useQuery({
    queryKey: ["pm", "workspace", "line-managers"],
    queryFn: () => pmWorkspaceService.getLineManagers(),
  });
  const team = useQuery({
    queryKey: ["pm", "workspace", "line-managers", id, "team"],
    queryFn: () => pmWorkspaceService.getLineManagerTeam(id),
    enabled: validId,
  });
  const manager = managers.data?.results.find((item) => item.id === id);
  const today = managers.data?.business_today ?? currentBusinessDateISO();
  const [todayYear, todayMonth] = today.split("-").map(Number);
  const month = selectedMonth ?? { year: todayYear, month: todayMonth - 1 };
  const range = getMonthRangeIso(month.year, month.month);
  const monthLabel = new Intl.DateTimeFormat("en", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(month.year, month.month, 1)));
  const years = Array.from(
    new Set([month.year, ...Array.from({ length: 8 }, (_, index) => todayYear + 2 - index)])
  ).sort((a, b) => b - a);
  const leave = useQuery({
    queryKey: ["pm", "workspace", "leave", range],
    queryFn: () => pmWorkspaceService.getLeaveWindow(range),
    enabled: validId && Boolean(manager) && tab === "leave",
  });
  const pending = useQuery({
    queryKey: ["pm", "leave", { user: id, status: "pending", page: 1, page_size: 50 }],
    queryFn: () =>
      leaveService.getPmRequests({ user: id, status: "pending", page: 1, page_size: 50 }),
    enabled: validId && Boolean(manager) && tab === "leave",
  });
  const skills = useQuery({
    queryKey: ["pm", "skills", "matrix", id],
    queryFn: () => loadSkillsMatrix(id),
    enabled: validId && Boolean(manager) && Boolean(team.data) && tab === "skills",
  });
  const sharedMeetingNotes = useQuery({
    queryKey: ["pm", "scorecard", "latest-note", id, "meeting"],
    queryFn: () => loadLatestSharedNote(id, "meeting"),
    enabled: validId && Boolean(manager),
    retry: false,
  });
  const sharedPipNotes = useQuery({
    queryKey: ["pm", "scorecard", "latest-note", id, "pip"],
    queryFn: () => loadLatestSharedNote(id, "pip"),
    enabled: validId && Boolean(manager),
    retry: false,
  });
  const latestSharedNote =
    sharedMeetingNotes.isSuccess && sharedPipNotes.isSuccess
      ? [sharedMeetingNotes.data, sharedPipNotes.data]
          .filter((rec) => rec != null)
          .sort((a, b) => b.recorded_date.localeCompare(a.recorded_date))[0]
      : undefined;
  const currentMonthKey = `${todayYear}-${String(todayMonth).padStart(2, "0")}`;
  const teamMembers = team.data?.results ?? [];
  const clientCounts = new Map<string, number>();
  for (const member of teamMembers) {
    for (const c of member.clients) {
      clientCounts.set(c, (clientCounts.get(c) ?? 0) + 1);
    }
  }
  const sortedClientCounts = Array.from(clientCounts.entries()).sort((a, b) => b[1] - a[1]);
  const teamSeniorities = Array.from(
    new Set(teamMembers.map((m) => m.seniority).filter((s): s is string => Boolean(s)))
  ).sort();
  const filteredTeam = teamMembers.filter((member) => {
    const q = teamSearch.trim().toLowerCase();
    if (teamStatusFilter === "on_leave" && !member.on_leave_today) return false;
    if (teamStatusFilter === "working" && member.on_leave_today) return false;
    if (teamSeniorityFilter !== "all" && member.seniority !== teamSeniorityFilter) return false;
    if (!q) return true;
    return [member.name, member.seniority ?? "", ...member.clients, ...member.techs]
      .join(" ")
      .toLowerCase()
      .includes(q);
  });
  const teamIds = new Set(team.data?.results.map((member) => member.id) ?? []);
  const teamSkills = (skills.data ?? []).filter((row) => teamIds.has(row.user_id));
  const monthRows = (leave.data?.results ?? []).filter(
    (row) =>
      (row.status === "pending" || row.status === "approved") &&
      (row.user_id === id || row.line_manager_ids.includes(id))
  );
  const leaveClients = Array.from(new Set(monthRows.flatMap((row) => row.clients ?? []))).sort();
  if (leaveClient !== "all" && !leaveClients.includes(leaveClient)) leaveClients.push(leaveClient);
  const filteredRows = monthRows.filter((row) => {
    const search = leaveSearch.trim().toLowerCase();
    return (
      (leaveStatus === "all" || row.status === leaveStatus) &&
      (leaveClient === "all" || (row.clients ?? []).includes(leaveClient)) &&
      (!search ||
        [row.user_name, row.team_name ?? "", ...(row.clients ?? [])]
          .join(" ")
          .toLowerCase()
          .includes(search))
    );
  });
  const balanceFor = (userId: number) =>
    userId === id
      ? (manager?.balance ?? null)
      : (teamMembers.find((member) => member.id === userId)?.balance ?? null);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to={fromAvailability ? "/pm/team-availability" : "/pm/line-managers"}
            className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs font-medium"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            {fromAvailability ? "Back to Team availability" : "All Line Managers"}
          </Link>
          {manager && (
            <>
              <span aria-hidden="true" className="text-muted-foreground/60 text-xs">
                /
              </span>
              <Select
                name="Line Manager"
                value={String(id)}
                onValueChange={(value) =>
                  navigate(`/pm/line-managers/${value}`, { state: location.state })
                }
              >
                <SelectTrigger aria-label="Line Manager" className="w-auto min-w-[180px] text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {managers.data?.results.map((item) => (
                    <SelectItem key={item.id} value={String(item.id)}>
                      {item.name}
                      {item.team_name ? ` · ${item.team_name}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </>
          )}
        </div>
        <Link
          to="/pm/scorecard"
          className="border-border bg-card text-primary hover:bg-accent inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium whitespace-nowrap transition-colors"
        >
          Open PM Scorecard
          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>
      {!validId || managers.isError || (managers.data && !manager) ? (
        <ErrorCard
          title="Line Manager unavailable"
          message="This Line Manager or their team could not be loaded."
          onRetry={() => {
            void managers.refetch();
            if (validId) void team.refetch();
          }}
        />
      ) : managers.isLoading ? (
        <p role="status" aria-busy="true" className="text-muted-foreground text-sm">
          Loading Line Manager…
        </p>
      ) : manager ? (
        <>
          <header className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className="bg-primary/10 text-primary flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-semibold"
            >
              {getInitials(manager.name)}
            </span>
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                <h1 className="text-foreground text-xl font-bold tracking-tight">{manager.name}</h1>
                <span className="text-muted-foreground text-xs">
                  {[
                    manager.team_name ?? "No team assigned",
                    manager.seniority,
                    typeof manager.pending_overtime_count === "number"
                      ? `Overtime pending: ${manager.pending_overtime_count} (info only)`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </div>
              {sortedClientCounts.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="text-muted-foreground">Clients served by this team:</span>
                  {sortedClientCounts.map(([client, count]) => (
                    <Badge key={client} variant="outline" className="gap-1 font-normal">
                      <span>{client}</span>
                      <span className="text-muted-foreground font-mono tabular-nums">{count}</span>
                    </Badge>
                  ))}
                </div>
              )}
            </div>
          </header>

          <PmSlaChartCard manager={manager} />

          {(sharedMeetingNotes.isError || sharedPipNotes.isError) && (
            <ErrorCard
              title="Latest shared note unavailable"
              message="The latest published meeting or PIP summary could not be checked."
              onRetry={() => {
                if (sharedMeetingNotes.isError) void sharedMeetingNotes.refetch();
                if (sharedPipNotes.isError) void sharedPipNotes.refetch();
              }}
            />
          )}

          {latestSharedNote && (
            <section
              aria-label="Latest shared note"
              className="border-border bg-card flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 shadow-xs"
            >
              <div className="flex min-w-0 items-start gap-2.5">
                <FileText
                  className="text-muted-foreground mt-0.5 h-4 w-4 shrink-0"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="text-muted-foreground text-[11px] font-medium tracking-wide uppercase">
                    Latest shared note ·{" "}
                    <span className="text-foreground font-semibold normal-case">
                      {latestSharedNote.title}
                    </span>{" "}
                    <span className="font-mono normal-case tabular-nums">
                      ({latestSharedNote.recorded_date})
                    </span>
                  </p>
                  <p className="text-foreground mt-0.5 truncate text-xs">
                    {latestSharedNote.shared_summary}
                  </p>
                </div>
              </div>
              <Link
                to="/pm/scorecard"
                className="text-primary inline-flex shrink-0 items-center gap-1 text-xs font-medium hover:underline"
              >
                See all records in PM Scorecard
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </section>
          )}

          {team.isLoading ? (
            <p role="status" aria-busy="true">
              Loading team…
            </p>
          ) : team.isError ? (
            <ErrorCard
              title="Team unavailable"
              message="This team could not be loaded."
              onRetry={() => void team.refetch()}
            />
          ) : (
            <Tabs
              value={tab}
              onValueChange={setTab}
              variant="underline"
              layoutId="pm-lm-detail-tabs"
            >
              <TabsList className="w-full">
                <TabsTrigger value="team" className="gap-1.5">
                  <Users className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Team</span>
                  <Badge variant="secondary" className="font-mono text-[11px] tabular-nums">
                    {teamMembers.length}
                  </Badge>
                </TabsTrigger>
                <TabsTrigger value="leave" className="gap-1.5">
                  <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Leave</span>
                  {manager.pending_leave_count > 0 && (
                    <Badge className="font-mono text-[11px] tabular-nums">
                      {manager.pending_leave_count}
                    </Badge>
                  )}
                </TabsTrigger>
                <TabsTrigger value="overtime" className="gap-1.5">
                  <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Overtime &amp; Standby</span>
                </TabsTrigger>
                <TabsTrigger value="skills" className="gap-1.5">
                  <GraduationCap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Skills</span>
                </TabsTrigger>
              </TabsList>
              <TabsContent value="team">
                <section
                  aria-label="Team members"
                  className="border-border bg-card overflow-hidden rounded-xl border shadow-xs"
                >
                  <div className="border-border/70 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <SearchField
                        value={teamSearch}
                        onChange={setTeamSearch}
                        placeholder="Search employee, role, client..."
                        aria-label="Search team members"
                        className="w-64 max-w-full"
                      />
                      <Select value={teamStatusFilter} onValueChange={setTeamStatusFilter}>
                        <SelectTrigger aria-label="Filter team status" className="w-36 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">All statuses</SelectItem>
                          <SelectItem value="working">Working</SelectItem>
                          <SelectItem value="on_leave">On leave</SelectItem>
                        </SelectContent>
                      </Select>
                      {teamSeniorities.length > 0 && (
                        <Select value={teamSeniorityFilter} onValueChange={setTeamSeniorityFilter}>
                          <SelectTrigger
                            aria-label="Filter team seniority"
                            className="w-36 text-xs"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="all">All seniority</SelectItem>
                            {teamSeniorities.map((level) => (
                              <SelectItem key={level} value={level}>
                                {level}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    </div>
                    <span className="text-muted-foreground inline-flex items-center gap-1 text-xs">
                      <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      Read-only roster
                    </span>
                  </div>

                  {filteredTeam.length ? (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className={TABLE_HEAD_ROW_CLASS}>
                            <th className={TABLE_HEAD_CELL_CLASS}>Employee</th>
                            <th className={TABLE_HEAD_CELL_CLASS}>Team</th>
                            <th className={TABLE_HEAD_CELL_CLASS}>Clients</th>
                            <th className={TABLE_HEAD_CELL_CLASS}>Status</th>
                            <th className={TABLE_HEAD_CELL_CLASS}>
                              <span className="sr-only">View</span>
                            </th>
                          </tr>
                        </thead>
                        <tbody className={TABLE_BODY_DIVIDER_CLASS}>
                          {filteredTeam.map((member) => (
                            <tr key={member.id} className={TABLE_ROW_HOVER_CLASS}>
                              <td className={TABLE_BODY_CELL_CLASS}>
                                <div className="flex items-center gap-2.5">
                                  <span
                                    aria-hidden="true"
                                    className="bg-muted text-foreground flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                                  >
                                    {getInitials(member.name)}
                                  </span>
                                  <div className="min-w-0">
                                    <p className="text-foreground truncate font-medium">
                                      {member.name}
                                    </p>
                                    <p className="text-muted-foreground truncate text-xs">
                                      {[
                                        member.techs.slice(0, 2).join(", ") || null,
                                        member.seniority,
                                      ]
                                        .filter(Boolean)
                                        .join(" · ") || "Team member"}
                                    </p>
                                  </div>
                                </div>
                              </td>
                              <td className={TABLE_BODY_CELL_CLASS}>
                                <span className="text-foreground text-xs whitespace-nowrap">
                                  {member.team_name ?? manager.team_name ?? "—"}
                                </span>
                              </td>
                              <td className={TABLE_BODY_CELL_CLASS}>
                                {member.clients.length === 0 ? (
                                  <span className="text-muted-foreground text-xs">No clients</span>
                                ) : (
                                  <div className="flex flex-wrap items-center gap-1">
                                    {member.clients.slice(0, 2).map((client) => (
                                      <Badge
                                        key={client}
                                        variant="outline"
                                        className="text-xs font-normal"
                                      >
                                        {client}
                                      </Badge>
                                    ))}
                                    {member.clients.length > 2 && (
                                      <Badge
                                        variant="secondary"
                                        className="font-mono text-[11px] tabular-nums"
                                      >
                                        +{member.clients.length - 2}
                                      </Badge>
                                    )}
                                  </div>
                                )}
                              </td>
                              <td className={TABLE_BODY_CELL_CLASS}>
                                {member.on_leave_today ? (
                                  <span className="border-tone-warning-border bg-tone-warning-surface text-tone-warning-text inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap">
                                    On leave
                                  </span>
                                ) : (
                                  <span className="border-tone-success-border bg-tone-success-surface text-tone-success-text inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap">
                                    Working
                                  </span>
                                )}
                              </td>
                              <td className={`${TABLE_BODY_CELL_CLASS} text-right`}>
                                <PmEmployeeDrawer
                                  member={member}
                                  today={today}
                                  triggerLabel="View"
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="text-muted-foreground p-8 text-center text-sm">
                      {teamMembers.length === 0
                        ? "No team members are currently in scope."
                        : "No team members match your filter."}
                    </p>
                  )}
                </section>
              </TabsContent>
              <TabsContent value="overtime">
                <PmOvertimeStandbyTab
                  key={manager.id}
                  managerId={manager.id}
                  managerName={manager.name}
                  initialMonthKey={currentMonthKey}
                />
              </TabsContent>
              <TabsContent value="skills">
                <section
                  aria-label="Team skills"
                  className="border-border bg-card overflow-hidden rounded-xl border shadow-xs"
                >
                  <div className="border-border/70 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
                    <div className="flex items-center gap-2">
                      <h2 className="text-foreground text-sm font-semibold">Team skills</h2>
                      {teamSkills.length > 0 && (
                        <Badge variant="secondary" className="font-mono text-xs tabular-nums">
                          {teamSkills.length}
                        </Badge>
                      )}
                    </div>
                    <span className="text-muted-foreground inline-flex items-center gap-1 text-xs">
                      <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      Read-only ratings
                    </span>
                  </div>
                  {skills.isLoading ? (
                    <div className="space-y-2 p-4" role="status" aria-busy="true">
                      {[0, 1, 2].map((i) => (
                        <div key={i} className="bg-muted h-10 animate-pulse rounded-md" />
                      ))}
                    </div>
                  ) : skills.isError ? (
                    <div className="p-4">
                      <ErrorCard
                        title="Skills unavailable"
                        message="Team skills could not be loaded."
                        onRetry={() => void skills.refetch()}
                      />
                    </div>
                  ) : teamSkills.length ? (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className={TABLE_HEAD_ROW_CLASS}>
                            <th className={TABLE_HEAD_CELL_CLASS}>Employee</th>
                            <th className={TABLE_HEAD_CELL_CLASS}>Rated skills</th>
                            <th className={cn(TABLE_HEAD_CELL_CLASS, "text-right")}>Count</th>
                          </tr>
                        </thead>
                        <tbody className={TABLE_BODY_DIVIDER_CLASS}>
                          {teamSkills.map((row) => {
                            const displayName = row.full_name || row.username;
                            const member = teamMembers.find((item) => item.id === row.user_id);
                            return (
                              <tr key={row.user_id} className={TABLE_ROW_HOVER_CLASS}>
                                <td className={TABLE_BODY_CELL_CLASS}>
                                  <div className="flex items-center gap-2.5">
                                    <span
                                      aria-hidden="true"
                                      className="bg-muted text-foreground flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                                    >
                                      {getInitials(displayName)}
                                    </span>
                                    {member ? (
                                      <PmEmployeeDrawer
                                        member={member}
                                        today={today}
                                        initialTab="skills"
                                      />
                                    ) : (
                                      <span className="text-foreground truncate font-medium">
                                        {displayName}
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className={TABLE_BODY_CELL_CLASS}>
                                  {row.skills.length ? (
                                    <div className="flex flex-wrap gap-1.5">
                                      {row.skills.map((skill) => (
                                        <Badge
                                          key={skill.user_skill_id}
                                          variant={skill.level >= 4 ? "default" : "outline"}
                                          className="gap-1 text-xs font-normal"
                                        >
                                          <span>{skill.skill_name}</span>
                                          <span className="font-mono font-semibold tabular-nums">
                                            {skill.level}/5
                                          </span>
                                        </Badge>
                                      ))}
                                    </div>
                                  ) : (
                                    <span className="text-muted-foreground text-xs">
                                      No ratings recorded
                                    </span>
                                  )}
                                </td>
                                <td
                                  className={cn(
                                    TABLE_BODY_CELL_CLASS,
                                    "text-muted-foreground text-right font-mono text-xs tabular-nums"
                                  )}
                                >
                                  {row.skills.length}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="text-muted-foreground p-8 text-center text-sm">
                      No team skills available.
                    </p>
                  )}
                </section>
              </TabsContent>
              <TabsContent value="leave">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-foreground font-semibold">
                      Line Manager leave · {manager.name}
                    </h2>
                    <p className="text-muted-foreground text-xs">
                      Decide your paired Line Manager's requests; team leave is read-only.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <PmLineManagerLeaveDrawer
                      key={manager.id}
                      manager={manager}
                      today={today}
                      triggerLabel={
                        manager.balance
                          ? `${manager.balance.remaining}d left · ${manager.balance.year} balance`
                          : "Leave history & balance"
                      }
                    />
                    <Button variant="ghost" size="sm" asChild>
                      <Link to="/pm/leave">
                        PM leave workspace <ArrowUpRight aria-hidden="true" />
                      </Link>
                    </Button>
                  </div>
                </div>
                <PmDecisionTable
                  requests={(pending.data?.results ?? []).filter(
                    (row) => row.user === id && row.status === "pending"
                  )}
                  totalCount={pending.data?.count ?? 0}
                  lineManagers={manager ? [manager] : []}
                  windowRows={leave.data?.results ?? []}
                  overlapWindow={leave.data}
                  overlapStatus={leave.isError ? "error" : leave.isPending ? "loading" : "ready"}
                  todayIso={today}
                  isLoading={pending.isLoading}
                  isError={pending.isError}
                  onRetry={() => void pending.refetch()}
                  title="Pending your decision"
                  roster={team.data?.results}
                />
                <section
                  aria-label="Upcoming approved leave"
                  className="border-border bg-card overflow-hidden rounded-xl border shadow-xs"
                >
                  <div className="border-border/70 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
                    <h2 className="text-foreground text-sm font-semibold">
                      Upcoming approved leave
                    </h2>
                    <PmLineManagerLeaveDrawer
                      key={`upcoming-${manager.id}`}
                      manager={manager}
                      today={today}
                      triggerLabel="View balance and full history"
                    />
                  </div>
                  <PmUpcomingApprovedLeave
                    managerId={manager.id}
                    managerName={manager.name}
                    today={today}
                  />
                </section>
                <section
                  aria-label="Team leave"
                  className="border-border bg-card space-y-3 rounded-xl border p-4"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 aria-live="polite" className="text-foreground mr-auto font-semibold">
                      Team leave · {monthLabel}
                    </h2>
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label="Previous month"
                      onClick={() => setSelectedMonth(shiftYearMonth(month.year, month.month, -1))}
                    >
                      Previous
                    </Button>
                    <Select
                      name="Month"
                      value={String(month.month)}
                      onValueChange={(value) =>
                        setSelectedMonth({ year: month.year, month: Number(value) })
                      }
                    >
                      <SelectTrigger aria-label="Month" className="w-36">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {Array.from({ length: 12 }, (_, index) => (
                          <SelectItem key={index} value={String(index)}>
                            {new Intl.DateTimeFormat("en", {
                              month: "long",
                              timeZone: "UTC",
                            }).format(new Date(Date.UTC(2024, index, 1)))}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Select
                      name="Year"
                      value={String(month.year)}
                      onValueChange={(value) =>
                        setSelectedMonth({ year: Number(value), month: month.month })
                      }
                    >
                      <SelectTrigger aria-label="Year" className="w-24">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {years.map((value) => (
                          <SelectItem key={value} value={String(value)}>
                            {value}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label="Next month"
                      onClick={() => setSelectedMonth(shiftYearMonth(month.year, month.month, 1))}
                    >
                      Next
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setSelectedMonth(null)}>
                      Today
                    </Button>
                  </div>
                  <p className="text-muted-foreground text-xs">
                    History reflects current team membership and current pairing, not past team
                    assignments.
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <SearchField
                      aria-label="Search team leave"
                      placeholder="Search people, teams, clients"
                      value={leaveSearch}
                      onChange={setLeaveSearch}
                      className="w-full sm:w-64"
                    />
                    <Select name="Leave status" value={leaveStatus} onValueChange={setLeaveStatus}>
                      <SelectTrigger aria-label="Leave status" className="w-36">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All statuses</SelectItem>
                        <SelectItem value="approved">Approved</SelectItem>
                        <SelectItem value="pending">Pending</SelectItem>
                      </SelectContent>
                    </Select>
                    <Select name="Client" value={leaveClient} onValueChange={setLeaveClient}>
                      <SelectTrigger aria-label="Client" className="w-40">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All clients</SelectItem>
                        {leaveClients.map((client) => (
                          <SelectItem key={client} value={client}>
                            {client}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button
                      variant="ghost"
                      onClick={() => {
                        setLeaveSearch("");
                        setLeaveStatus("all");
                        setLeaveClient("all");
                      }}
                    >
                      Reset filters
                    </Button>
                  </div>
                  <SegmentedSwitch
                    ariaLabel="Leave display"
                    tone="ink"
                    value={leaveView}
                    onChange={setLeaveView}
                    options={[
                      { value: "timeline", label: "Timeline" },
                      { value: "list", label: "List" },
                    ]}
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={leave.isLoading || leave.isError || filteredRows.length === 0}
                    onClick={() => {
                      const csv = buildTeamAvailabilityCsv(
                        filteredRows.map((row) => ({
                          groupLabel: manager.name,
                          row,
                          bucketLabel:
                            row.status === "approved"
                              ? "Approved"
                              : row.is_line_manager
                                ? "Pending your decision"
                                : "Pending Line Manager decision",
                        }))
                      );
                      triggerCsvDownload(`pm-team-leave-${id}-${range.from.slice(0, 7)}.csv`, csv);
                    }}
                  >
                    <Download className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                    Export manager and team leave CSV ({filteredRows.length}) ·{" "}
                    {range.from.slice(0, 7)}
                  </Button>
                  {leave.isLoading ? (
                    <p role="status" aria-busy="true">
                      Loading leave…
                    </p>
                  ) : leave.isError ? (
                    <ErrorCard
                      title="Leave unavailable"
                      message="Team leave could not be loaded."
                      onRetry={() => void leave.refetch()}
                    />
                  ) : leaveView === "timeline" ? (
                    <>
                      {filteredRows.length === 0 && (
                        <p className="text-muted-foreground text-sm">
                          No recorded leave matches the current filters.
                        </p>
                      )}
                      <PmTeamLeaveTimeline
                        key={`${id}-${range.from}`}
                        rows={filteredRows}
                        year={month.year}
                        month={month.month}
                        today={today}
                        members={team.data?.results ?? []}
                        manager={manager}
                      />
                    </>
                  ) : filteredRows.length ? (
                    <>
                      <div className="hidden overflow-x-auto md:block">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className={TABLE_HEAD_ROW_CLASS}>
                              <th className={TABLE_HEAD_CELL_CLASS}>Person</th>
                              <th className={TABLE_HEAD_CELL_CLASS}>Dates</th>
                              <th className={TABLE_HEAD_CELL_CLASS}>Days</th>
                              <th className={TABLE_HEAD_CELL_CLASS}>Type</th>
                              <th className={TABLE_HEAD_CELL_CLASS}>Status</th>
                              <th className={TABLE_HEAD_CELL_CLASS}>Balance</th>
                              <th className={TABLE_HEAD_CELL_CLASS}>
                                <span className="sr-only">Open</span>
                              </th>
                            </tr>
                          </thead>
                          <tbody className={TABLE_BODY_DIVIDER_CLASS}>
                            {filteredRows.map((row) => {
                              const member = team.data?.results.find(
                                (item) => item.id === row.user_id
                              );
                              const isManagerRow = row.user_id === manager.id;
                              const balance = balanceFor(row.user_id);
                              const balanceTotal = balance
                                ? balance.allowance + balance.carry_over
                                : null;
                              return (
                                <tr key={row.id} className={TABLE_ROW_HOVER_CLASS}>
                                  <td className={TABLE_BODY_CELL_CLASS}>
                                    <div className="flex items-center gap-2.5">
                                      <span
                                        aria-hidden="true"
                                        className="bg-muted text-foreground flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                                      >
                                        {getInitials(row.user_name)}
                                      </span>
                                      <div className="min-w-0">
                                        <p className="text-foreground truncate font-medium">
                                          {row.user_name}
                                        </p>
                                        <p className="text-muted-foreground truncate text-xs">
                                          {isManagerRow ? "Line Manager" : "Employee"}
                                          {row.team_name ? ` · ${row.team_name}` : ""}
                                        </p>
                                      </div>
                                    </div>
                                  </td>
                                  <td className={TABLE_BODY_CELL_CLASS}>
                                    <span className="text-foreground font-mono text-xs whitespace-nowrap tabular-nums">
                                      {formatShortDateRange(row.start_date, row.end_date)}
                                    </span>
                                  </td>
                                  <td className={TABLE_BODY_CELL_CLASS}>
                                    <span className="text-muted-foreground font-mono text-xs tabular-nums">
                                      {row.days_in_window}d
                                    </span>
                                  </td>
                                  <td className={TABLE_BODY_CELL_CLASS}>
                                    <span className="text-foreground text-xs whitespace-nowrap">
                                      {formatLeaveTypeLabel(row.request_type)}
                                    </span>
                                  </td>
                                  <td className={TABLE_BODY_CELL_CLASS}>
                                    <StatusBadge
                                      variant={row.status === "approved" ? "approved" : "pending"}
                                      isCompact
                                    />
                                  </td>
                                  <td className={TABLE_BODY_CELL_CLASS}>
                                    <span className="text-muted-foreground font-mono text-xs tabular-nums">
                                      {balance && balanceTotal !== null
                                        ? `${balance.remaining} of ${balanceTotal}`
                                        : "Unavailable"}
                                    </span>
                                  </td>
                                  <td className={`${TABLE_BODY_CELL_CLASS} text-right`}>
                                    {isManagerRow ? (
                                      <PmLineManagerLeaveDrawer
                                        manager={manager}
                                        today={today}
                                        triggerLabel="Open"
                                      />
                                    ) : member ? (
                                      <PmEmployeeDrawer
                                        member={member}
                                        today={today}
                                        initialTab="leave"
                                        initialLeaveMonth={month}
                                        triggerLabel="Open"
                                      />
                                    ) : (
                                      <span className="text-muted-foreground text-xs">—</span>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                      <div className="divide-border/50 divide-y md:hidden">
                        {filteredRows.map((row) => {
                          const member = team.data?.results.find((item) => item.id === row.user_id);
                          const isManagerRow = row.user_id === manager.id;
                          const balance = balanceFor(row.user_id);
                          const balanceTotal = balance
                            ? balance.allowance + balance.carry_over
                            : null;
                          return (
                            <div key={row.id} className="space-y-2 p-4">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="text-foreground truncate text-sm font-medium">
                                    {row.user_name}
                                  </p>
                                  <p className="text-muted-foreground truncate text-xs">
                                    {isManagerRow ? "Line Manager" : "Employee"}
                                    {row.team_name ? ` · ${row.team_name}` : ""}
                                  </p>
                                </div>
                                <StatusBadge
                                  variant={row.status === "approved" ? "approved" : "pending"}
                                  isCompact
                                />
                              </div>
                              <p className="text-foreground font-mono text-xs tabular-nums">
                                {formatShortDateRange(row.start_date, row.end_date)} ·{" "}
                                {row.days_in_window}d · {formatLeaveTypeLabel(row.request_type)}
                              </p>
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-muted-foreground font-mono text-xs tabular-nums">
                                  Balance:{" "}
                                  {balance && balanceTotal !== null
                                    ? `${balance.remaining} of ${balanceTotal}`
                                    : "Unavailable"}
                                </span>
                                {isManagerRow ? (
                                  <PmLineManagerLeaveDrawer
                                    manager={manager}
                                    today={today}
                                    triggerLabel="Open"
                                  />
                                ) : member ? (
                                  <PmEmployeeDrawer
                                    member={member}
                                    today={today}
                                    initialTab="leave"
                                    initialLeaveMonth={month}
                                    triggerLabel="Open"
                                  />
                                ) : null}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  ) : (
                    <p className="text-muted-foreground text-sm">
                      No recorded leave matches the current filters.
                    </p>
                  )}
                </section>
              </TabsContent>
            </Tabs>
          )}
        </>
      ) : null}
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { Button } from "@/components/ui/button";
import { SearchField } from "@/components/ui/SearchField";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { currentBusinessDateISO } from "@/lib/date-format-utils";
import {
  formatLeaveTypeLabel,
  formatShortDateRange,
  getMonthRangeIso,
  shiftYearMonth,
} from "@/lib/pmLeaveUtils";
import { pmWorkspaceService } from "@/services/pmWorkspaceService";
import { leaveService } from "@/services/leaveService";
import { matrixService } from "@/plugins/skills/services/skillsService";
import type { TeamMatrixRow } from "@/plugins/skills/types/skills";
import { PmTeamLeaveTimeline } from "./PmTeamLeaveTimeline";
import { PmEmployeeDrawer } from "./PmEmployeeDrawer";
import { PmDecisionTable } from "./PmDecisionTable";
import { PmLineManagerLeaveDrawer } from "./PmLineManagerLeaveDrawer";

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
  const [leaveView, setLeaveView] = useState<"timeline" | "list">("timeline");
  const [leaveSearch, setLeaveSearch] = useState("");
  const [leaveStatus, setLeaveStatus] = useState("all");
  const [leaveClient, setLeaveClient] = useState("all");
  const previousManagerId = useRef(id);
  useEffect(() => {
    if (previousManagerId.current !== id) {
      previousManagerId.current = id;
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

  return (
    <div className="space-y-5">
      <Link
        to={fromAvailability ? "/pm/team-availability" : "/pm/line-managers"}
        className="text-primary inline-flex items-center gap-1 text-sm hover:underline"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />{" "}
        {fromAvailability ? "Back to Team availability" : "All Line Managers"}
      </Link>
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
          <header>
            <Select
              name="Line Manager"
              value={String(id)}
              onValueChange={(value) =>
                navigate(`/pm/line-managers/${value}`, { state: location.state })
              }
            >
              <SelectTrigger aria-label="Line Manager" className="mb-2 w-64 max-w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {managers.data?.results.map((item) => (
                  <SelectItem key={item.id} value={String(item.id)}>
                    {item.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <h1 className="text-foreground text-2xl font-semibold">{manager.name}</h1>
            <p className="text-muted-foreground text-sm">
              {manager.team_name ?? "No team assigned"}
            </p>
          </header>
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
                <TabsTrigger value="team">Team</TabsTrigger>
                <TabsTrigger value="leave">Leave</TabsTrigger>
                <TabsTrigger value="skills">Skills</TabsTrigger>
              </TabsList>
              <TabsContent value="team">
                <section
                  aria-label="Team members"
                  className="border-border bg-card rounded-xl border p-4"
                >
                  <h2 className="text-foreground text-base font-semibold">Team</h2>
                  {team.data?.results.length ? (
                    <ul className="divide-border mt-3 divide-y">
                      {team.data.results.map((member) => (
                        <li
                          key={member.id}
                          className="flex flex-wrap items-center justify-between gap-2 py-3"
                        >
                          <div>
                            <PmEmployeeDrawer member={member} today={today} />
                            <p className="text-muted-foreground text-xs">
                              {member.clients.join(", ") || "No clients"}
                            </p>
                          </div>
                          <Badge variant="outline">
                            {member.on_leave_today ? "On leave today" : "Working"}
                          </Badge>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-muted-foreground mt-3 text-sm">
                      No team members are currently in scope.
                    </p>
                  )}
                </section>
              </TabsContent>
              <TabsContent value="skills">
                <section
                  aria-label="Team skills"
                  className="border-border bg-card rounded-xl border p-4"
                >
                  <h2 className="text-foreground font-semibold">Team skills</h2>
                  {skills.isLoading ? (
                    <p role="status">Loading skills…</p>
                  ) : skills.isError ? (
                    <ErrorCard
                      title="Skills unavailable"
                      message="Team skills could not be loaded."
                      onRetry={() => void skills.refetch()}
                    />
                  ) : teamSkills.length ? (
                    <ul className="divide-border mt-3 divide-y">
                      {teamSkills.map((row) => (
                        <li key={row.user_id} className="space-y-1 py-3">
                          <p className="font-medium">{row.full_name || row.username}</p>
                          {row.skills.length ? (
                            <ul className="flex flex-wrap gap-2">
                              {row.skills.map((skill) => (
                                <li key={skill.user_skill_id}>
                                  <Badge variant="outline">
                                    {skill.skill_name} · {skill.level}/5
                                  </Badge>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className="text-muted-foreground text-xs">No ratings recorded.</p>
                          )}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-muted-foreground mt-3 text-sm">No team skills available.</p>
                  )}
                </section>
              </TabsContent>
              <TabsContent value="leave">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-foreground font-semibold">
                    Line Manager leave · {manager.name}
                  </h2>
                  <PmLineManagerLeaveDrawer key={manager.id} manager={manager} today={today} />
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
                  showViewAll
                />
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
                  <div role="group" aria-label="Leave display" className="flex gap-2">
                    <Button
                      size="sm"
                      variant={leaveView === "timeline" ? "default" : "outline"}
                      aria-pressed={leaveView === "timeline"}
                      onClick={() => setLeaveView("timeline")}
                    >
                      Timeline
                    </Button>
                    <Button
                      size="sm"
                      variant={leaveView === "list" ? "default" : "outline"}
                      aria-pressed={leaveView === "list"}
                      onClick={() => setLeaveView("list")}
                    >
                      List
                    </Button>
                  </div>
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
                    <ul className="divide-border divide-y">
                      {filteredRows.map((row) => {
                        const member = team.data?.results.find((item) => item.id === row.user_id);
                        return (
                          <li
                            key={row.id}
                            className="flex flex-wrap items-center justify-between gap-2 py-3"
                          >
                            <div>
                              {row.user_id === manager.id ? (
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-medium">{row.user_name}</span>
                                  <PmLineManagerLeaveDrawer manager={manager} today={today} />
                                </div>
                              ) : member ? (
                                <PmEmployeeDrawer
                                  member={member}
                                  today={today}
                                  initialTab="leave"
                                  initialLeaveMonth={month}
                                />
                              ) : (
                                <p className="font-medium">{row.user_name}</p>
                              )}
                              <p className="text-muted-foreground text-xs">
                                {formatShortDateRange(row.start_date, row.end_date)} ·{" "}
                                {formatLeaveTypeLabel(row.request_type)}
                              </p>
                            </div>
                            <Badge variant="outline">
                              {row.status === "pending" ? "Pending" : "Approved"}
                            </Badge>
                          </li>
                        );
                      })}
                    </ul>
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

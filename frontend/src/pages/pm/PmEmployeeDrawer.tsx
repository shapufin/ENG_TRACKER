import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatLeaveTypeLabel, formatShortDateRange, getMonthRangeIso } from "@/lib/pmLeaveUtils";
import { userSkillService } from "@/plugins/skills/services/skillsService";
import { ticketKPIService } from "@/plugins/ticket_kpi/services/ticketKPIService";
import { pmWorkspaceService, type PmTeamMember } from "@/services/pmWorkspaceService";

export function PmEmployeeDrawer({
  member,
  lookup,
  today,
  initialTab = "overview",
  initialLeaveMonth,
}: (
  | { member: PmTeamMember; lookup?: never }
  | { member?: never; lookup: { id: number; name: string; managerId: number } }
) & {
  today: string;
  initialTab?: "overview" | "leave";
  initialLeaveMonth?: { year: number; month: number };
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
        <Button type="button" variant="link" className="h-auto p-0">
          {memberName}
        </Button>
      </DialogTrigger>
      <DialogContent side="right" size="panel-md">
        <DialogTitle>{memberName}</DialogTitle>
        <DialogDescription>Read-only team member details</DialogDescription>
        {lookup && roster.isLoading ? (
          <p role="status">Loading employee…</p>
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
            <TabsContent value="overview">
              <div className="space-y-2 text-sm">
                <p>Team: {resolvedMember.team_name ?? "Unavailable"}</p>
                <p>Clients: {resolvedMember.clients.join(", ") || "None assigned"}</p>
                <p>Status: {resolvedMember.on_leave_today ? "On leave today" : "Working"}</p>
              </div>
            </TabsContent>
            <TabsContent value="tickets">
              {tickets.isLoading ? (
                <p role="status">Loading tickets…</p>
              ) : tickets.isError ? (
                <ErrorCard
                  title="Tickets unavailable"
                  message="Ticket metrics could not be loaded."
                  onRetry={() => void tickets.refetch()}
                />
              ) : tickets.data?.has_data === false ? (
                <p>No ticket data for this month.</p>
              ) : tickets.data ? (
                <div className="space-y-2 text-sm">
                  <p>Total tickets: {tickets.data.total_tickets}</p>
                  <p>Closed: {tickets.data.closed_tickets}</p>
                  <p>Open: {tickets.data.open_tickets}</p>
                </div>
              ) : null}
            </TabsContent>
            <TabsContent value="leave">
              {leave.isLoading ? (
                <p role="status">Loading leave…</p>
              ) : leave.isError ? (
                <ErrorCard
                  title="Leave unavailable"
                  message="Leave could not be loaded."
                  onRetry={() => void leave.refetch()}
                />
              ) : (
                <div className="space-y-2 text-sm">
                  <p>{leaveRange.from.slice(0, 7)} · read-only</p>
                  {resolvedMember.balance && (
                    <p>
                      Annual balance {resolvedMember.balance.year}:{" "}
                      {resolvedMember.balance.remaining} days remaining
                    </p>
                  )}
                  {leaveRows.length ? (
                    <ul>
                      {leaveRows.map((row) => (
                        <li key={row.id}>
                          {formatShortDateRange(row.start_date, row.end_date)} ·{" "}
                          {formatLeaveTypeLabel(row.request_type)} · {row.status}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p>No recorded leave this month.</p>
                  )}
                </div>
              )}
            </TabsContent>
            <TabsContent value="skills">
              {skills.isLoading ? (
                <p role="status">Loading skills…</p>
              ) : skills.isError ? (
                <>
                  <ErrorCard
                    title="Skills unavailable"
                    message="Skills could not be loaded."
                    onRetry={() => void skills.refetch()}
                  />
                  {skillsPage > 1 && (
                    <Button variant="outline" onClick={() => setSkillsPage(1)}>
                      Return to first skills page
                    </Button>
                  )}
                </>
              ) : skills.data?.results.length ? (
                <div className="space-y-2">
                  <p className="text-muted-foreground text-xs">
                    {skills.isPlaceholderData
                      ? `Loading page ${skillsPage}…`
                      : `Page ${skillsPage} · ${skills.data.count} ratings.`}
                  </p>
                  <ul>
                    {skills.data.results.map((skill) => (
                      <li key={skill.id}>
                        {skill.skill_name ?? "Skill"} · {skill.level}/5
                      </li>
                    ))}
                  </ul>
                  <div className="flex gap-2">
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
                <p>No skills recorded.</p>
              )}
            </TabsContent>
          </Tabs>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

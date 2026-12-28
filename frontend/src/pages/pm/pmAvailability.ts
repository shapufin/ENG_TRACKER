import { buildDays } from "@/lib/pmLeaveUtils";
import type {
  PmLineManagerSummary,
  PmTeamMember,
  PmWorkspaceLeaveRow,
} from "@/services/pmWorkspaceService";

export type Grouping = "line_manager" | "client";
export type StatusFilter = "all" | "approved" | "waiting";

export interface AbsentPerson {
  id: number;
  name: string;
  lm?: PmLineManagerSummary;
  member?: PmTeamMember;
}

export interface AvailabilityGroup {
  key: string;
  name: string;
  lm?: PmLineManagerSummary;
  /** The rows on screen and in the export, in that order. */
  rows: PmWorkspaceLeaveRow[];
  /** Team size; null while a roster is missing, so no partial total is shown. */
  total: number | null;
  onLeave: number;
  peak: { count: number; day: string } | null;
  absent: AbsentPerson[];
}

const UNASSIGNED = "Unassigned";
/** A longer timeline is unreadable and slow to draw, so a longer range is a list. */
export const TIMELINE_MAX_DAYS = 92;
export const clientsOf = (clients: string[]) => (clients.length > 0 ? clients : [UNASSIGNED]);
export const countPeople = (rows: PmWorkspaceLeaveRow[]) =>
  new Set(rows.map((row) => row.user_id)).size;

const matchesStatus = (row: PmWorkspaceLeaveRow, filter: StatusFilter) =>
  filter === "all" || (row.status === "pending") === (filter === "waiting");

/** Managers first, then one person after another, so the export reads like the timeline. */
function orderByPerson(rows: PmWorkspaceLeaveRow[]) {
  const people = new Map<number, PmWorkspaceLeaveRow[]>();
  for (const row of rows) people.set(row.user_id, [...(people.get(row.user_id) ?? []), row]);
  return [...people.values()]
    .sort((a, b) => Number(b[0].is_line_manager) - Number(a[0].is_line_manager))
    .flat();
}

const NO_HOLIDAYS: ReadonlySet<string> = new Set();

/** Whether a name, team, Line Manager or client matches the search box. */
export function searchMatcher(search: string) {
  const query = search.trim().toLowerCase();
  return (parts: string[]) => !query || parts.join(" ").toLowerCase().includes(query);
}

export const rowSearchParts = (row: PmWorkspaceLeaveRow, lmName: ReadonlyMap<number, string>) => [
  row.user_name,
  row.team_name ?? "",
  ...row.line_manager_ids.map((id) => lmName.get(id) ?? ""),
  ...row.clients,
];

/**
 * The first working day with the most people out; weekends and public holidays count only
 * if nothing else is shown.
 */
export function mostOutOnOneDay(
  rows: PmWorkspaceLeaveRow[],
  from: string,
  to: string,
  holidays: ReadonlySet<string> = NO_HOLIDAYS
) {
  const days = buildDays(from, to);
  const weekdays = days.filter(
    (day) => new Date(`${day}T00:00:00Z`).getUTCDay() % 6 !== 0 && !holidays.has(day)
  );
  let best: { count: number; day: string } | null = null;
  for (const day of weekdays.length > 0 ? weekdays : days) {
    const count = countPeople(rows.filter((r) => r.start_date <= day && r.end_date >= day));
    if (count > (best?.count ?? 0)) best = { count, day };
  }
  return best;
}

interface AbsentCandidate extends AbsentPerson {
  searchParts: string[];
}

/** A group before the search box is applied: everything that does not depend on what is typed. */
export interface AvailabilityStats extends Omit<AvailabilityGroup, "rows" | "absent"> {
  counted: PmWorkspaceLeaveRow[];
  idle: AbsentCandidate[];
}

export function computeAvailabilityStats({
  grouping,
  rows,
  lineManagers,
  rosters,
  status,
  from,
  to,
  holidays,
  client: onlyClient,
}: {
  grouping: Grouping;
  rows: PmWorkspaceLeaveRow[];
  lineManagers: PmLineManagerSummary[];
  rosters: ReadonlyMap<number, PmTeamMember[]>;
  status: StatusFilter;
  from: string;
  to: string;
  holidays?: ReadonlySet<string>;
  /** Client grouping only: show this client alone. */
  client?: string | null;
}): AvailabilityStats[] {
  const onLeaveAtAll = new Set(rows.map((row) => row.user_id));

  const build = (
    key: string,
    name: string,
    groupRows: PmWorkspaceLeaveRow[],
    people: Array<AbsentPerson & { clients: string[]; team: string; manager: string }>,
    rostersReady: boolean,
    lm?: PmLineManagerSummary
  ): AvailabilityStats => {
    const counted = groupRows.filter((row) => matchesStatus(row, status));
    return {
      key,
      name,
      lm,
      counted,
      total: rostersReady
        ? new Set([...people.map((p) => p.id), ...groupRows.map((r) => r.user_id)]).size
        : null,
      onLeave: countPeople(counted),
      peak: mostOutOnOneDay(counted, from, to, holidays),
      // A list built from some rosters only would read as complete.
      idle:
        status === "all" && rostersReady
          ? people
              .filter((p) => !onLeaveAtAll.has(p.id))
              .map((p) => ({ ...p, searchParts: [p.name, p.team, p.manager, ...p.clients] }))
          : [],
    };
  };

  const teamOf = (lm: PmLineManagerSummary) => [
    { id: lm.id, name: lm.name, lm, clients: lm.clients, team: lm.team_name ?? "", manager: "" },
    ...(rosters.get(lm.id) ?? []).map((member) => ({
      id: member.id,
      name: member.name,
      member,
      clients: member.clients,
      team: member.team_name ?? "",
      manager: lm.name,
    })),
  ];

  if (grouping === "line_manager") {
    return lineManagers.map((lm) =>
      build(
        `lm-${lm.id}`,
        lm.name,
        rows.filter((row) => row.line_manager_ids.includes(lm.id)),
        teamOf(lm),
        rosters.has(lm.id),
        lm
      )
    );
  }

  const rostersReady = lineManagers.every((lm) => rosters.has(lm.id));
  const people = [...new Map(lineManagers.flatMap(teamOf).map((p) => [p.id, p])).values()];
  const clients = [...new Set(rows.flatMap((row) => clientsOf(row.clients)))].sort((a, b) =>
    a.localeCompare(b)
  );
  return clients
    .filter((client) => !onlyClient || client === onlyClient)
    .map((client) =>
      build(
        `client-${client}`,
        client,
        rows.filter((row) => clientsOf(row.clients).includes(client)),
        people.filter((p) => clientsOf(p.clients).includes(client)),
        rostersReady
      )
    );
}

/** The search box narrows what is listed and exported, never a team's own figures. */
export function filterAvailabilityGroups(
  stats: AvailabilityStats[],
  grouping: Grouping,
  search: string,
  lineManagers: PmLineManagerSummary[]
): AvailabilityGroup[] {
  const matches = searchMatcher(search);
  const lmName = new Map(lineManagers.map((lm) => [lm.id, lm.name]));
  const groups = stats.map(({ counted, idle, ...group }) => ({
    ...group,
    rows: orderByPerson(counted.filter((row) => matches(rowSearchParts(row, lmName)))),
    absent: idle.filter((person) => matches(person.searchParts)),
  }));
  // A client with no row to show is left out; a Line Manager's team always stays.
  return grouping === "client" ? groups.filter((group) => group.rows.length > 0) : groups;
}

export function buildAvailabilityGroups({
  search,
  ...args
}: Parameters<typeof computeAvailabilityStats>[0] & { search: string }): AvailabilityGroup[] {
  return filterAvailabilityGroups(
    computeAvailabilityStats(args),
    args.grouping,
    search,
    args.lineManagers
  );
}

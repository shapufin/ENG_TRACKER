import { AVAILABILITY_MAX_WINDOW_DAYS, diffIsoDays } from "@/lib/pmLeaveUtils";
import type { PmWorkspaceLeaveRow } from "@/services/pmWorkspaceService";

export type StatusFilter = "all" | "approved" | "pending";

export interface LeaveFilters {
  managerId: number | null;
  status: StatusFilter;
  search: string;
}

const NO_TEAM = "No team";

export const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const countPeople = (rows: PmWorkspaceLeaveRow[]) =>
  new Set(rows.map((row) => row.user_id)).size;

/** Every paired Line Manager of the person, each once. */
export const managerNames = (row: PmWorkspaceLeaveRow, names: ReadonlyMap<number, string>) =>
  [...new Set(row.line_manager_ids)].flatMap((id) => names.get(id) ?? []);

/** The one list on screen and in the export: each request once, by start date. */
export function selectLeave(
  rows: PmWorkspaceLeaveRow[],
  { managerId, status, search }: LeaveFilters,
  names: ReadonlyMap<number, string>
) {
  const query = search.trim().toLowerCase();
  return rows
    .filter(
      (row) =>
        (managerId === null || row.line_manager_ids.includes(managerId)) &&
        (status === "all" || row.status === status) &&
        [row.user_name, row.team_name ?? "", ...managerNames(row, names)].some((text) =>
          text.toLowerCase().includes(query)
        )
    )
    .sort((a, b) => a.start_date.localeCompare(b.start_date) || a.id - b.id);
}

export interface TeamLeave {
  team: string;
  /** The paired Line Managers of the listed people, A-Z. */
  managers: string[];
  /** One entry per person: their requests, in the order given. */
  people: PmWorkspaceLeaveRow[][];
}

/** Teams A-Z, "No team" last; in each, the Line Manager's own leave first. */
export function groupByTeam(
  rows: PmWorkspaceLeaveRow[],
  names: ReadonlyMap<number, string>
): TeamLeave[] {
  const teams = new Map<string, Map<number, PmWorkspaceLeaveRow[]>>();
  for (const row of rows) {
    const team = row.team_name || NO_TEAM;
    const people = teams.get(team) ?? new Map<number, PmWorkspaceLeaveRow[]>();
    teams.set(team, people.set(row.user_id, [...(people.get(row.user_id) ?? []), row]));
  }
  return [...teams]
    .sort(([a], [b]) => Number(a === NO_TEAM) - Number(b === NO_TEAM) || a.localeCompare(b))
    .map(([team, people]) => ({
      team,
      managers: [
        ...new Set([...people.values()].flat().flatMap((row) => managerNames(row, names))),
      ].sort((a, b) => a.localeCompare(b)),
      people: [...people.values()].sort(
        (a, b) => Number(b[0].is_line_manager) - Number(a[0].is_line_manager)
      ),
    }));
}

/** Why these dates cannot be asked for, or null. Both ends are included. */
export function rangeProblem(from: string, to: string) {
  const days = diffIsoDays(from, to) + 1;
  if (days < 1) return "Choose an end date on or after the start date.";
  if (days > AVAILABILITY_MAX_WINDOW_DAYS)
    return `Choose ${AVAILABILITY_MAX_WINDOW_DAYS} days or fewer.`;
  return null;
}

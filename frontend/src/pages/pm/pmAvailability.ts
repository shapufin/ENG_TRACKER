import { AVAILABILITY_MAX_WINDOW_DAYS, diffIsoDays } from "@/lib/pmLeaveUtils";
import type { PmWorkspaceLeaveRow } from "@/services/pmWorkspaceService";

export type StatusFilter = "all" | "approved" | "pending";

export interface LeaveFilters {
  status: StatusFilter;
  search: string;
}

const NO_TEAM = "No team";

export const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const countPeople = (rows: PmWorkspaceLeaveRow[]) =>
  new Set(rows.map((row) => row.user_id)).size;

/** The one list on screen and in the export: each request once, by start date. */
export function selectLeave(rows: PmWorkspaceLeaveRow[], { status, search }: LeaveFilters) {
  const query = search.trim().toLowerCase();
  return [...new Map(rows.map((row) => [row.id, row])).values()]
    .filter(
      (row) =>
        (status === "all" || row.status === status) &&
        (row.team_name || NO_TEAM).toLowerCase().includes(query)
    )
    .sort((a, b) => a.start_date.localeCompare(b.start_date) || a.id - b.id);
}

/** Why these dates cannot be asked for, or null. Both ends are included. */
export function rangeProblem(from: string, to: string) {
  const days = diffIsoDays(from, to) + 1;
  if (days < 1) return "Choose an end date on or after the start date.";
  if (days > AVAILABILITY_MAX_WINDOW_DAYS)
    return `Choose ${AVAILABILITY_MAX_WINDOW_DAYS} days or fewer.`;
  return null;
}

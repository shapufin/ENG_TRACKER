import { AVAILABILITY_MAX_WINDOW_DAYS, diffIsoDays } from "@/lib/pmLeaveUtils";
import type {
  PmLineManagerSummary,
  PmTeamMember,
  PmWorkspaceLeaveRow,
} from "@/services/pmWorkspaceService";

export type StatusFilter = "all" | "approved" | "pending";

export interface LeaveFilters {
  managerId: number | null;
  client: string | null;
  status: StatusFilter;
  search: string;
}

/** Only for `PmAvailabilityGroup.tsx`, which no page uses since the list of 2026-12-28. */
export interface AbsentPerson {
  id: number;
  name: string;
  member?: PmTeamMember;
}
export interface AvailabilityGroup {
  key: string;
  name: string;
  lm?: PmLineManagerSummary;
  rows: PmWorkspaceLeaveRow[];
  total: number | null;
  onLeave: number;
  peak: { count: number; day: string } | null;
  absent: AbsentPerson[];
}

const UNASSIGNED = "Unassigned";
export const clientsOf = (row: PmWorkspaceLeaveRow) =>
  row.clients.length > 0 ? row.clients : [UNASSIGNED];

export const countPeople = (rows: PmWorkspaceLeaveRow[]) =>
  new Set(rows.map((row) => row.user_id)).size;

/** Every paired Line Manager of the person, each once. */
export const managerNames = (row: PmWorkspaceLeaveRow, names: ReadonlyMap<number, string>) =>
  [...new Set(row.line_manager_ids)].flatMap((id) => names.get(id) ?? []);

/** The one list on screen and in the export: each request once, by start date. */
export function selectLeave(
  rows: PmWorkspaceLeaveRow[],
  { managerId, client, status, search }: LeaveFilters,
  names: ReadonlyMap<number, string>
) {
  const query = search.trim().toLowerCase();
  return rows
    .filter(
      (row) =>
        (managerId === null || row.line_manager_ids.includes(managerId)) &&
        (client === null || clientsOf(row).includes(client)) &&
        (status === "all" || row.status === status) &&
        [row.user_name, row.team_name ?? "", ...managerNames(row, names), ...clientsOf(row)].some(
          (text) => text.toLowerCase().includes(query)
        )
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

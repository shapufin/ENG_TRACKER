import type { PmSlaLineManager, PmTicketsLineManager } from "@/services/pmMetricsService";
import type { PmScorecardLineManagerRow } from "@/services/pmScorecardService";

export type SortKey = "name" | "health" | "waiting" | "breaches" | "tickets" | "records";
export type SortDir = "asc" | "desc";

export interface SortState {
  key: SortKey;
  dir: SortDir;
}

export const DEFAULT_SORT: SortState = { key: "breaches", dir: "desc" };

export function metricValueOf(
  lm: PmScorecardLineManagerRow,
  key: SortKey,
  slaById: ReadonlyMap<number, PmSlaLineManager>,
  ticketsById: ReadonlyMap<number, PmTicketsLineManager>
): number | null {
  const sla = slaById.get(lm.id);
  const tickets = ticketsById.get(lm.id);
  switch (key) {
    case "health":
      return sla?.on_time_pct ?? null;
    case "waiting":
      return sla?.waiting ?? null;
    case "breaches":
      return sla?.breaches ?? null;
    case "tickets":
      return tickets?.resolved ?? null;
    case "records":
      return lm.record_count;
    default:
      return null;
  }
}

/** Same order the scorecard table shows: nulls last, then name as the tie-break. */
export function sortScorecardRows(
  rows: PmScorecardLineManagerRow[],
  sort: SortState,
  slaById: ReadonlyMap<number, PmSlaLineManager>,
  ticketsById: ReadonlyMap<number, PmTicketsLineManager>
): PmScorecardLineManagerRow[] {
  const dirMul = sort.dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    if (sort.key === "name") {
      return a.name.localeCompare(b.name) * dirMul;
    }
    const va = metricValueOf(a, sort.key, slaById, ticketsById);
    const vb = metricValueOf(b, sort.key, slaById, ticketsById);
    if (va == null && vb == null) return a.name.localeCompare(b.name);
    if (va == null) return 1;
    if (vb == null) return -1;
    if (va !== vb) return (va - vb) * dirMul;
    return a.name.localeCompare(b.name);
  });
}

/** Columns and cell text for the ticket-mapping preview tables. */

// `raw_data` is the whole uploaded row as an object; it only prints "[object Object]".
const HIDDEN_COLUMNS = new Set(["raw_data"]);

export const previewColumns = (row: Record<string, unknown>): string[] =>
  Object.keys(row).filter((key) => !HIDDEN_COLUMNS.has(key));

export const previewCell = (value: unknown): string =>
  value === null || value === undefined || value === "" ? "—" : String(value);

/** Convert a ServiceNow business duration in seconds (e.g. "557" or "557.0")
 *  into "Xh Ym", keeping already-formatted "Xh Ym" text as-is. */
export const formatBusinessDuration = (value: unknown): string => {
  if (value === null || value === undefined) return "—";
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return "—";
    if (/^\d+h\s+\d+m$/i.test(trimmed)) return trimmed;
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0) return "—";
    const totalMinutes = Math.round(parsed / 60);
    return `${Math.floor(totalMinutes / 60)}h ${totalMinutes % 60}m`;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 0) return "—";
    const totalMinutes = Math.round(value / 60);
    return `${Math.floor(totalMinutes / 60)}h ${totalMinutes % 60}m`;
  }
  return "—";
};

export const previewCellForColumn = (column: string, value: unknown): string =>
  column === "business_duration" ? formatBusinessDuration(value) : previewCell(value);

/** The API sends null for a metric that was not computed. */
export const formatHours = (value: number | null | undefined): string =>
  value != null ? `${value}h` : "N/A";

export const formatPct = (value: number | null | undefined): string =>
  value != null ? `${value}%` : "N/A";

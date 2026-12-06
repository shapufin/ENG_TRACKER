const TIME_RE = /^(\d{2}):(\d{2})$/;

export function parseTimeMinutes(time: string): number | null {
  const m = TIME_RE.exec(time.trim());
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

export function formatMinutesAsHHMM(totalMinutes: number): string {
  const wrapped = ((totalMinutes % 1440) + 1440) % 1440;
  const hh = String(Math.floor(wrapped / 60)).padStart(2, "0");
  const mm = String(wrapped % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function addHoursToTime(startTime: string, hoursToAdd: number): string | null {
  const startMin = parseTimeMinutes(startTime);
  if (startMin === null) return null;
  return formatMinutesAsHHMM(startMin + Math.round(hoursToAdd * 60));
}

export function isCrossMidnightRange(startTime: string, endTime: string): boolean {
  const s = parseTimeMinutes(startTime);
  const e = parseTimeMinutes(endTime);
  if (s === null || e === null) return false;
  return e <= s;
}

export interface OverlapCandidate {
  id: number;
  date: string;
  user?: number;
  start_time?: string | null;
  end_time?: string | null;
}

function toInterval(date: string, startTime: string, endTime: string): [number, number] | null {
  const s = parseTimeMinutes(startTime);
  const e = parseTimeMinutes(endTime);
  if (s === null || e === null) return null;
  const dayMs = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(dayMs)) return null;
  const dayMin = Math.floor(dayMs / 60000);
  const endOffset = e <= s ? e + 1440 : e;
  return [dayMin + s, dayMin + endOffset];
}

/**
 * Find any loaded same-user record whose half-open interval overlaps [startTime, endTime)
 * on `date` (including cross-midnight spillover from the previous day).
 */
export function findOverlappingHoursLog<T extends OverlapCandidate>(
  loadedLogs: T[],
  {
    date,
    startTime,
    endTime,
    editingId,
    userId,
  }: {
    date: string;
    startTime: string;
    endTime: string;
    editingId?: number | null;
    userId?: number;
  }
): T | null {
  if (!date) return null;
  const target = toInterval(date, startTime, endTime);
  if (!target) return null;

  for (const log of loadedLogs) {
    if (editingId != null && log.id === editingId) continue;
    if (userId != null && log.user != null && log.user !== userId) continue;
    if (!log.start_time || !log.end_time) continue;
    const candidate = toInterval(log.date, log.start_time.slice(0, 5), log.end_time.slice(0, 5));
    if (!candidate) continue;
    // Half-open [a, b) and [c, d) overlap iff a < d && c < b
    if (target[0] < candidate[1] && candidate[0] < target[1]) {
      return log;
    }
  }
  return null;
}

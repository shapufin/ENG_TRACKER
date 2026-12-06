export interface HoursLogDayGroup<T> {
  /** Namespaced key — never a numeric record ID. */
  key: string;
  date: string;
  userId: number | string;
  items: T[];
  isMulti: boolean;
  totalHours: number;
  mixedStatus: "pending" | "approved" | "rejected" | "mixed";
  leafIds: number[];
}

export interface BuildHoursLogDayGroupsOptions<T> {
  getId: (row: T) => number;
  getDate: (row: T) => string;
  getUserId: (row: T) => number | string;
  getHours: (row: T) => number;
  getStatus: (row: T) => string | undefined;
}

export function buildHoursLogDayGroups<T>(
  rows: T[],
  { getId, getDate, getUserId, getHours, getStatus }: BuildHoursLogDayGroupsOptions<T>
): HoursLogDayGroup<T>[] {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const key = `group:${String(getUserId(row))}:${getDate(row)}`;
    const bucket = map.get(key);
    if (bucket) bucket.push(row);
    else map.set(key, [row]);
  }

  const groups: HoursLogDayGroup<T>[] = [];
  for (const [key, items] of map.entries()) {
    let totalHours = 0;
    const statuses = new Set<string>();
    const leafIds: number[] = [];
    for (const item of items) {
      const h = getHours(item);
      if (Number.isFinite(h)) totalHours += h;
      const s = getStatus(item);
      if (s) statuses.add(s);
      leafIds.push(getId(item));
    }

    let mixedStatus: HoursLogDayGroup<T>["mixedStatus"] = "mixed";
    if (statuses.size === 1) {
      const only = Array.from(statuses)[0];
      if (only === "pending" || only === "approved" || only === "rejected") {
        mixedStatus = only;
      }
    }

    groups.push({
      key,
      date: getDate(items[0]),
      userId: getUserId(items[0]),
      items,
      isMulti: items.length > 1,
      totalHours: Math.round(totalHours * 100) / 100,
      mixedStatus,
      leafIds,
    });
  }

  return groups;
}

/**
 * Pack complete groups into desktop pages against `pageSize`, never splitting
 * a multi-row group across page boundaries (an oversized group gets its own page).
 */
export function packHoursLogGroups<T>(
  groups: HoursLogDayGroup<T>[],
  pageSize: number
): HoursLogDayGroup<T>[][] {
  if (groups.length === 0) return [];
  const limit = Math.max(1, pageSize);
  const pages: HoursLogDayGroup<T>[][] = [];
  let current: HoursLogDayGroup<T>[] = [];
  let currentCount = 0;

  for (const group of groups) {
    const size = group.items.length;
    if (current.length > 0 && currentCount + size > limit) {
      pages.push(current);
      current = [group];
      currentCount = size;
    } else {
      current.push(group);
      currentCount += size;
    }
  }
  if (current.length > 0) pages.push(current);
  return pages;
}

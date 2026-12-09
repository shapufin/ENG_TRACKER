/** Snapshot the rows an action is about to change, keyed by id. */
export function captureById<T extends { id: string }>(rows: T[], ids: string[]): Map<string, T> {
  const wanted = new Set(ids);
  const snapshot = new Map<string, T>();
  for (const row of rows) {
    if (wanted.has(row.id)) snapshot.set(row.id, row);
  }
  return snapshot;
}

/** Put back only the snapshotted rows; every other row, including later edits, is kept as it is. */
export function restoreById<T extends { id: string }>(current: T[], snapshot: Map<string, T>): T[] {
  return current.map((row) => snapshot.get(row.id) ?? row);
}

/** Re-insert rows that were deleted, skipping any that already exist. */
export function restoreRemoved<T extends { id: string }>(current: T[], removed: T[]): T[] {
  const present = new Set(current.map((row) => row.id));
  const back = removed.filter((row) => !present.has(row.id));
  return [...back, ...current];
}

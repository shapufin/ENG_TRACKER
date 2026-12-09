type BalanceRecord = { type: string; status: string; days: number };

/**
 * Change to an employee's vacation balance when a request moves to nextStatus.
 * Approving takes the days; reverting gives them back. Sick and recovery never move it.
 */
export function balanceDelta(rec: BalanceRecord, nextStatus: string): number {
  if (rec.type !== 'vacation' || rec.status === nextStatus) return 0;
  if (nextStatus === 'approved') return -rec.days;
  if (rec.status === 'approved') return rec.days;
  return 0;
}

/** Balance may go negative (overdraft is shown as a warning, never clamped). */
export function applyBalanceDelta(balance: number, delta: number): number {
  return balance + delta;
}

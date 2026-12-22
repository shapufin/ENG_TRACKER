import type { LeaveBalance } from "@/types";
import { currentBusinessYear } from "@/lib/date-format-utils";

/**
 * Real remaining vacation days for the request-form allowance banner.
 * DRF serializes DecimalFields as strings, so values are normalized at this
 * boundary — the banner must never disappear on a string balance.
 * Matches `year` (default: current Europe/Tirane business year) so a future-year
 * row returned first by `-year` ordering never masks the current balance.
 */
export const getRemainingDays = (
  balances: LeaveBalance[] | undefined,
  year: number = currentBusinessYear()
): number => {
  const vacation = (balances ?? []).find(
    (b) => b.leave_type === "vacation" && !b.is_carry_over && b.year === year
  );
  const raw = vacation?.effective_available_days ?? vacation?.available_days ?? 0;
  const value = Number(raw);
  return Number.isFinite(value) ? value : 0;
};

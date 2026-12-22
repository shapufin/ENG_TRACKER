import type { LeaveBalance } from "@/types";
import { currentBusinessYear } from "@/lib/date-format-utils";
import { deriveVacationBalanceFromBalances } from "@/lib/vacation-utils";

/**
 * Full-year remaining vacation days (including active carry-over) for the
 * request-form allowance banner. Delegates to `deriveVacationBalanceFromBalances`
 * so DRF decimal-string normalization, active business-year filtering, and
 * `year - 1` carry-over handling live in one place.
 */
export const getRemainingDays = (
  balances: LeaveBalance[] | undefined,
  year: number = currentBusinessYear()
): number => deriveVacationBalanceFromBalances(balances, year)?.remainingDays ?? 0;

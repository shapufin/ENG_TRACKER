import type { CustomDateRange } from "@/pages/hours_logs/components/useHoursLogPageState";
import { currentBusinessMonthRange } from "@/lib/date-format-utils";

export const buildCurrentMonthDateParams = (customDateRange?: CustomDateRange | null) => {
  if (customDateRange && customDateRange.from && customDateRange.to) {
    return { date_from: customDateRange.from, date_to: customDateRange.to };
  }
  const { from, to } = currentBusinessMonthRange();
  return { date_from: from, date_to: to };
};

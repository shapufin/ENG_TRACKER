/**
 * DateRangeHistoryButton — date-range filter using the unified
 * DateRangePicker with Europe/Tirane current-business-month presets.
 */
import React, { useMemo } from "react";
import { DateRangePicker } from "@/components/ui/DateRangePicker";
import { currentBusinessMonthKey } from "@/lib/date-format-utils";
import { DEFAULT_QUICK_RANGES, type QuickRangePreset } from "@/lib/quickDateRanges";
import type { CustomDateRange } from "./useHoursLogPageState";

interface DateRangeHistoryButtonProps {
  customDateRange: CustomDateRange | null;
  onApply: (range: CustomDateRange | null) => void;
}

/** Return the [from, to] ISO bounds for the current Europe/Tirane business month. */
function getCurrentBusinessMonthRange(): CustomDateRange {
  const monthKey = currentBusinessMonthKey();
  const [yearStr, monthStr] = monthKey.split("-");
  const lastDay = new Date(Date.UTC(Number(yearStr), Number(monthStr), 0)).getUTCDate();
  return {
    from: `${monthKey}-01`,
    to: `${monthKey}-${String(lastDay).padStart(2, "0")}`,
  };
}

/** Return the full month before the current Europe/Tirane business month. */
function getPreviousBusinessMonthRange(): CustomDateRange {
  const [yearStr, monthStr] = currentBusinessMonthKey().split("-");
  const previousMonth = new Date(Date.UTC(Number(yearStr), Number(monthStr) - 2, 1));
  const monthKey = `${previousMonth.getUTCFullYear()}-${String(previousMonth.getUTCMonth() + 1).padStart(2, "0")}`;
  const lastDay = new Date(
    Date.UTC(previousMonth.getUTCFullYear(), previousMonth.getUTCMonth() + 1, 0)
  ).getUTCDate();
  return {
    from: `${monthKey}-01`,
    to: `${monthKey}-${String(lastDay).padStart(2, "0")}`,
  };
}

export const DateRangeHistoryButton: React.FC<DateRangeHistoryButtonProps> = ({
  customDateRange,
  onApply,
}) => {
  const currentMonthRange = getCurrentBusinessMonthRange();

  const presets = useMemo<QuickRangePreset[]>(() => {
    const rest = DEFAULT_QUICK_RANGES.filter((p) => p.label !== "This month").map((preset) =>
      preset.label === "Last month"
        ? { ...preset, getRange: getPreviousBusinessMonthRange }
        : preset
    );
    return [
      {
        label: "Current Month",
        getRange: getCurrentBusinessMonthRange,
      },
      ...rest,
    ];
  }, []);

  const handleChange = ({ from, to }: { from: string; to: string }) => {
    if (!from || !to) {
      onApply(null);
      return;
    }
    if (from === currentMonthRange.from && to === currentMonthRange.to) {
      onApply(null);
      return;
    }
    onApply({ from, to });
  };

  const displayRange = customDateRange ?? currentMonthRange;

  return (
    <DateRangePicker
      from={displayRange.from}
      to={displayRange.to}
      onChange={handleChange}
      presets={presets}
      ariaLabel="Reporting period"
      placeholder="Filter Date"
      className="w-auto min-w-[220px]"
    />
  );
};

import React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatMonthLabel } from "@/lib/monthOptions";
import { APP_INCEPTION_YEAR, currentBusinessMonthKey } from "@/lib/date-format-utils";

interface MonthPickerProps {
  /** Currently selected month in "YYYY-MM-DD" (first of month) or "YYYY-MM" format. */
  value: string;
  /** Called with the selected month string (same format as `value`). */
  onMonthChange: (month: string) => void;
  /** Months listed whatever year is shown, e.g. those with something pending. */
  includeMonths?: string[];
  /** Optional placeholder shown when no value is selected. */
  placeholder?: string;
  /** Trigger width (px). Default 180. */
  triggerWidth?: number;
  disabled?: boolean;
  className?: string;
  "aria-label"?: string;
}

/**
 * Month picker dropdown with year steps. Lists the selected year's months up to the
 * current business month, plus `includeMonths`. The value is stored as the first day of
 * the month ("YYYY-MM-01") to stay compatible with date-range filters.
 */
export const MonthPicker: React.FC<MonthPickerProps> = ({
  value,
  onMonthChange,
  includeMonths = [],
  placeholder = "Select month",
  triggerWidth = 180,
  disabled,
  className,
  "aria-label": ariaLabel,
}) => {
  // Normalize value to "YYYY-MM-01" for matching against options.
  const selected = value ? `${value.slice(0, 7)}-01` : "";
  const current = `${currentBusinessMonthKey()}-01`;
  const currentYear = Number(current.slice(0, 4));
  const year = Number((selected || current).slice(0, 4));
  const yearMonths = Array.from(
    { length: 12 },
    (_, index) => `${year}-${String(index + 1).padStart(2, "0")}-01`
  ).filter((month) => month <= current);
  const monthOptions = [
    ...new Set([
      ...yearMonths,
      ...includeMonths.map((month) => `${month.slice(0, 7)}-01`),
      ...(selected ? [selected] : []),
    ]),
  ]
    .sort()
    .reverse();
  const stepYear = (delta: number) => {
    const month = `${year + delta}${(selected || current).slice(4)}`;
    onMonthChange(month > current ? current : month);
  };
  const yearButton = (delta: -1 | 1, label: string, Icon: typeof ChevronLeft, off: boolean) => (
    <Button
      type="button"
      variant="outline"
      size="control"
      className="px-2"
      aria-label={label}
      disabled={disabled || off}
      onClick={() => stepYear(delta)}
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
    </Button>
  );

  return (
    <div className="flex items-center gap-1">
      {yearButton(-1, "Previous year", ChevronLeft, year <= APP_INCEPTION_YEAR)}
      <Select value={selected} onValueChange={onMonthChange} disabled={disabled}>
        <SelectTrigger className={className} style={{ width: triggerWidth }} aria-label={ariaLabel}>
          <SelectValue placeholder={placeholder}>
            {selected ? formatMonthLabel(selected) : placeholder}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          {monthOptions.map((m) => (
            <SelectItem key={m} value={m}>
              {formatMonthLabel(m)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {yearButton(1, "Next year", ChevronRight, year >= currentYear)}
    </div>
  );
};

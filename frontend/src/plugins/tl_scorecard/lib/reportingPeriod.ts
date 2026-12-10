import { currentBusinessMonthKey, currentBusinessYear } from "@/lib/date-format-utils";

export const SCORECARD_PATH = "/tl-scorecard";
export const VISUALIZE_PATH = "/tl-scorecard/visualize";

export function getScorecardPeriod(params: URLSearchParams) {
  const currentYear = currentBusinessYear();
  // Match the API's bounds (2000-2100); a hand-edited `?year=` falls back to the business year.
  const yearParam = Number(params.get("year"));
  const year =
    Number.isInteger(yearParam) && yearParam >= 2000 && yearParam <= 2100 ? yearParam : currentYear;

  const currentMonthKey = currentBusinessMonthKey();
  const defaultMonth = year === currentYear ? `${currentMonthKey}-01` : `${year}-01-01`;
  const rawMonth = params.get("month");
  const isValidMonth = (val: string | null): val is string => {
    if (!val) return false;
    const match = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(val);
    if (!match) return false;
    const y = Number(match[1]);
    const m = Number(match[2]);
    return y === year && m >= 1 && m <= 12;
  };
  const month = isValidMonth(rawMonth)
    ? rawMonth.length === 7
      ? `${rawMonth}-01`
      : rawMonth.slice(0, 7) + "-01"
    : defaultMonth;
  return { currentYear, currentMonthKey, year, month };
}

export function trailingScorecardMonths(month: string) {
  const year = Number(month.slice(0, 4));
  const monthNumber = Number(month.slice(5, 7));
  return Array.from({ length: 6 }, (_, index) =>
    new Date(Date.UTC(year, monthNumber - 6 + index, 1)).toISOString().slice(0, 10)
  );
}

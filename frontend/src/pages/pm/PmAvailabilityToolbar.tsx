import { useState } from "react";
import { RotateCcw, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DateRangePicker, type DateRange } from "@/components/ui/DateRangePicker";
import { SearchField } from "@/components/ui/SearchField";
import { SegmentedSwitch } from "@/components/ui/SegmentedSwitch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import type { AvailabilityPreset } from "@/lib/pmLeaveUtils";
import type { LeaveFilters, StatusFilter } from "./pmAvailability";

const ALL = "__all__";
const STATUS_LABELS: Record<StatusFilter, string> = {
  all: "All statuses",
  approved: "Approved",
  pending: "Pending",
};

function FilterSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className="w-full sm:w-52">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function PmAvailabilityToolbar({
  preset,
  onPreset,
  from,
  to,
  onRange,
  filters,
  onFilters,
  managers,
  clients,
  onReset,
}: {
  preset: AvailabilityPreset | null;
  onPreset: (preset: AvailabilityPreset) => void;
  from: string;
  to: string;
  onRange: (range: DateRange) => void;
  filters: LeaveFilters;
  onFilters: (change: Partial<LeaveFilters>) => void;
  managers: ReadonlyMap<number, string>;
  clients: string[];
  /** Absent while everything is at its default. */
  onReset?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const { managerId, client, status, search } = filters;
  const active = [
    managerId !== null && managers.get(managerId),
    client,
    status !== "all" && STATUS_LABELS[status],
  ].filter(Boolean);

  return (
    <section aria-label="Team availability filters" className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <SegmentedSwitch
          ariaLabel="Date range presets"
          value={preset}
          onChange={onPreset}
          options={[
            { value: "today", label: "Today" },
            { value: "next_14d", label: "Next 14 days" },
            { value: "this_month", label: "This month" },
          ]}
        />
        {/* No quick ranges here: they follow the browser clock, the presets follow Tirane. */}
        <DateRangePicker
          from={from}
          to={to}
          onChange={onRange}
          presets={[]}
          ariaLabel={`Date range: ${formatDateDDMMYYYY(from)} - ${formatDateDDMMYYYY(to)}`}
          className="w-full sm:w-56"
        />
        <SearchField
          value={search}
          onChange={(next) => onFilters({ search: next })}
          placeholder="Search person, team, client…"
          aria-label="Search team availability"
          className="w-auto min-w-0 flex-1 sm:max-w-72"
        />
        <Button
          type="button"
          variant="outline"
          size="control"
          aria-expanded={open}
          aria-controls="availability-filters"
          onClick={() => setOpen((shown) => !shown)}
        >
          <SlidersHorizontal className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
          Filters
        </Button>
        {onReset && (
          <Button type="button" variant="ghost" size="control" onClick={onReset}>
            <RotateCcw className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
            Reset
          </Button>
        )}
      </div>
      <div id="availability-filters">
        {open ? (
          <div className="flex flex-wrap gap-2">
            <FilterSelect
              label="Line Manager"
              value={managerId === null ? ALL : String(managerId)}
              options={[
                { value: ALL, label: "All Line Managers" },
                ...[...managers].map(([id, name]) => ({ value: String(id), label: name })),
              ]}
              onChange={(value) => onFilters({ managerId: value === ALL ? null : Number(value) })}
            />
            <FilterSelect
              label="Client"
              value={client ?? ALL}
              options={[
                { value: ALL, label: "All clients" },
                ...clients.map((name) => ({ value: name, label: name })),
              ]}
              onChange={(value) => onFilters({ client: value === ALL ? null : value })}
            />
            <FilterSelect
              label="Status"
              value={status}
              options={Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label }))}
              onChange={(value) => onFilters({ status: value as StatusFilter })}
            />
          </div>
        ) : (
          active.length > 0 && (
            <p className="text-muted-foreground text-xs">
              Filtered by <span className="text-foreground font-medium">{active.join(" · ")}</span>
            </p>
          )
        )}
      </div>
    </section>
  );
}

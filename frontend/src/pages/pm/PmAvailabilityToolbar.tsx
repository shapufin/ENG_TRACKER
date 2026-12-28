import { Download, HelpCircle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/Chip";
import { DateRangePicker, type DateRange } from "@/components/ui/DateRangePicker";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SearchField } from "@/components/ui/SearchField";
import { SegmentedSwitch } from "@/components/ui/SegmentedSwitch";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import type { AvailabilityPreset } from "@/lib/pmLeaveUtils";
import type { Grouping, StatusFilter } from "./pmAvailability";

const GROUPING_LABELS: Record<Grouping, string> = { line_manager: "Manager", client: "Client" };
const ALL_CLIENTS = "__all__";
const STATUS_OPTIONS: Array<{ id: StatusFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "approved", label: "Approved" },
  { id: "waiting", label: "Waiting" },
];

export function PmAvailabilityToolbar({
  preset,
  onPreset,
  from,
  to,
  onRange,
  grouping,
  onGrouping,
  status,
  onStatus,
  search,
  onSearch,
  clients,
  client,
  onClient,
  onReset,
  exportCount,
  exportDisabled,
  onExport,
}: {
  preset: AvailabilityPreset | null;
  onPreset: (preset: AvailabilityPreset) => void;
  from: string;
  to: string;
  onRange: (range: DateRange) => void;
  grouping: Grouping;
  onGrouping: (grouping: Grouping) => void;
  status: StatusFilter;
  onStatus: (status: StatusFilter) => void;
  search: string;
  onSearch: (search: string) => void;
  clients: string[];
  client: string | null;
  onClient: (client: string | null) => void;
  onReset: () => void;
  exportCount: number;
  exportDisabled: boolean;
  onExport: () => void;
}) {
  return (
    <section
      aria-label="Team availability filters"
      className="border-border bg-card space-y-3 rounded-xl border p-4 shadow-xs"
    >
      <div className="flex flex-wrap items-center gap-2">
        <SegmentedSwitch
          ariaLabel="Date range presets"
          value={preset}
          onChange={onPreset}
          options={[
            { value: "today", label: "Today" },
            { value: "next_14d", label: "14 days" },
            { value: "this_month", label: "Month" },
          ]}
        />
        {/* No quick ranges here: they follow the browser clock, the presets follow Tirane. */}
        <DateRangePicker
          from={from}
          to={to}
          onChange={onRange}
          presets={[]}
          ariaLabel={`Date range: ${formatDateDDMMYYYY(from)} - ${formatDateDDMMYYYY(to)}`}
          className="w-60 max-w-full"
        />
        <Popover>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="control-icon-xs"
              aria-label="About these figures"
            >
              <HelpCircle className="h-4 w-4" aria-hidden="true" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="text-muted-foreground w-72 space-y-2 text-xs">
            <p>Recorded leave only. Availability does not guarantee staffing coverage.</p>
            <p>Employee leave is decided by the Line Manager.</p>
            <p>Days are working days inside the chosen dates, on the Europe/Tirane calendar.</p>
            <p>"Most out on one day" skips weekends and public holidays.</p>
            <p>A half day counts as a person being out.</p>
          </PopoverContent>
        </Popover>
        <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
          <Select value={grouping} onValueChange={(value) => onGrouping(value as Grouping)}>
            <SelectTrigger aria-label="Group availability by" className="w-40">
              <span>Group: {GROUPING_LABELS[grouping]}</span>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="line_manager">{GROUPING_LABELS.line_manager}</SelectItem>
              <SelectItem value="client">{GROUPING_LABELS.client}</SelectItem>
            </SelectContent>
          </Select>
          {grouping === "client" && (
            <Select
              value={client ?? ALL_CLIENTS}
              onValueChange={(value) => onClient(value === ALL_CLIENTS ? null : value)}
            >
              <SelectTrigger aria-label="Client" className="w-44">
                <span className="truncate">{client ?? "All clients"}</span>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_CLIENTS}>All clients</SelectItem>
                {clients.map((name) => (
                  <SelectItem key={name} value={name}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <Button
            type="button"
            variant="outline"
            size="control"
            disabled={exportDisabled}
            onClick={onExport}
          >
            <Download className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            Export CSV ({exportCount})
          </Button>
        </div>
      </div>
      <div className="border-border/60 flex flex-col gap-2 border-t pt-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Status filter">
          {STATUS_OPTIONS.map((option) => (
            <Chip
              key={option.id}
              pressed={status === option.id}
              onClick={() => onStatus(option.id)}
            >
              {option.label}
            </Chip>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <SearchField
            value={search}
            onChange={onSearch}
            placeholder="Search person, team, client..."
            aria-label="Search team availability"
            className="flex-1 sm:w-72 sm:flex-none"
          />
          <Button type="button" variant="ghost" size="control" onClick={onReset}>
            <RotateCcw className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
            Reset
          </Button>
        </div>
      </div>
    </section>
  );
}

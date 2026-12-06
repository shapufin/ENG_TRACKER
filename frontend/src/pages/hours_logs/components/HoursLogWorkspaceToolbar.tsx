import React from "react";
import { Layers, List, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SearchField } from "@/components/ui/SearchField";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  formatHoursValue,
  type HoursLogPayrollFilter,
  type HoursLogStatusFilter,
  type HoursLogViewMode,
} from "./useHoursLogWorkspace";

export interface FacetOption {
  value: string;
  label: string;
}

interface HoursLogWorkspaceToolbarProps {
  viewMode: HoursLogViewMode;
  onViewModeChange: (mode: HoursLogViewMode) => void;
  groupedCount: number;
  allCount: number;
  filteredHours: number;
  filteredBlocks: number;
  filteredDays: number;
  search: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder: string;
  status: HoursLogStatusFilter;
  onStatusChange: (status: HoursLogStatusFilter) => void;
  statusCounts: { all: number; pending: number; approved: number; rejected: number };
  payroll: HoursLogPayrollFilter;
  onPayrollChange: (payroll: HoursLogPayrollFilter) => void;
  /** Optional route facet (e.g. Client on Overtime; omitted on Standby). */
  facetLabel?: string;
  facetOptions?: FacetOption[];
  facetKeys: string[];
  onFacetKeysChange: (keys: string[]) => void;
  onClearFacet: () => void;
  activeFacetChipLabel?: string;
  activeFilterCount: number;
  onResetFilters: () => void;
  columnsMenu?: React.ReactNode;
}

export const HoursLogWorkspaceToolbar: React.FC<HoursLogWorkspaceToolbarProps> = ({
  viewMode,
  onViewModeChange,
  groupedCount,
  allCount,
  filteredHours,
  filteredBlocks,
  filteredDays,
  search,
  onSearchChange,
  searchPlaceholder,
  status,
  onStatusChange,
  statusCounts,
  payroll,
  onPayrollChange,
  facetLabel,
  facetOptions,
  facetKeys,
  onFacetKeysChange,
  onClearFacet,
  activeFacetChipLabel,
  activeFilterCount,
  onResetFilters,
  columnsMenu,
}) => {
  const selectedFacetValue = facetKeys.length === 1 ? facetKeys[0] : "__all__";

  return (
    <div className="border-line-subtle flex flex-col gap-3 border-b pb-4">
      {/* Tier 1: View mode switcher + live readout */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Entry view mode"
          className="border-border bg-muted/60 inline-flex items-center rounded-lg border p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "grouped"}
            onClick={() => onViewModeChange("grouped")}
            className={cn(
              "focus-visible:ring-ring inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-hidden",
              viewMode === "grouped"
                ? "bg-card text-foreground shadow-2xs"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Layers className="h-3.5 w-3.5" />
            Grouped by Day
            <span className="text-muted-foreground tabular-nums">{groupedCount}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "all"}
            onClick={() => onViewModeChange("all")}
            className={cn(
              "focus-visible:ring-ring inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-hidden",
              viewMode === "all"
                ? "bg-card text-foreground shadow-2xs"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <List className="h-3.5 w-3.5" />
            All Entries
            <span className="text-muted-foreground tabular-nums">{allCount}</span>
          </button>
        </div>

        <div aria-live="polite" className="text-muted-foreground text-xs tabular-nums">
          <span className="text-foreground font-semibold">{formatHoursValue(filteredHours)}h</span>{" "}
          across {filteredBlocks} {filteredBlocks === 1 ? "block" : "blocks"} · {filteredDays}{" "}
          {filteredDays === 1 ? "day" : "days"}
        </div>
      </div>

      {/* Tier 2: Search, Status, optional Client/Facet, Payroll, Columns */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-[220px] flex-1">
          <SearchField
            value={search}
            onChange={onSearchChange}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            slashFocus
          />
        </div>

        <Select
          value={status ?? "__all__"}
          onValueChange={(v) =>
            onStatusChange(v === "__all__" ? null : (v as Exclude<HoursLogStatusFilter, null>))
          }
        >
          <SelectTrigger
            aria-label="Filter by status"
            className={cn(
              "w-auto min-w-[140px]",
              status && "border-primary/40 bg-primary/5 text-foreground"
            )}
          >
            <SelectValue placeholder="All Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__all__">All Status ({statusCounts.all})</SelectItem>
            <SelectItem value="pending">Pending ({statusCounts.pending})</SelectItem>
            <SelectItem value="approved">Approved ({statusCounts.approved})</SelectItem>
            <SelectItem value="rejected">Rejected ({statusCounts.rejected})</SelectItem>
          </SelectContent>
        </Select>

        {facetOptions && facetLabel && (
          <Select
            value={selectedFacetValue}
            onValueChange={(v) => onFacetKeysChange(v === "__all__" ? [] : [v])}
          >
            <SelectTrigger
              aria-label={`Filter by ${facetLabel.toLowerCase()}`}
              className={cn(
                "w-auto min-w-[140px]",
                facetKeys.length > 0 && "border-primary/40 bg-primary/5 text-foreground"
              )}
            >
              <SelectValue placeholder={`All ${facetLabel}s`} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">All {facetLabel}s</SelectItem>
              {facetOptions.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        <Select
          value={payroll ?? "__all__"}
          onValueChange={(v) =>
            onPayrollChange(v === "__all__" ? null : (v as Exclude<HoursLogPayrollFilter, null>))
          }
        >
          <SelectTrigger
            aria-label="Filter by payroll period"
            className={cn(
              "w-auto min-w-[145px]",
              payroll && "border-primary/40 bg-primary/5 text-foreground"
            )}
          >
            <SelectValue placeholder="All Payroll" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__all__">All Payroll</SelectItem>
            <SelectItem value="same_month">Same month</SelectItem>
            <SelectItem value="next_month">Next month</SelectItem>
            <SelectItem value="unassigned">Unassigned</SelectItem>
          </SelectContent>
        </Select>

        {columnsMenu}
      </div>

      {/* Active filter chips */}
      {activeFilterCount > 0 && (
        <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs">
          <span className="text-muted-foreground">Active filters:</span>
          {status && (
            <button
              type="button"
              onClick={() => onStatusChange(null)}
              className="border-border bg-muted/60 text-foreground hover:bg-muted inline-flex items-center gap-1 rounded-md border px-2 py-0.5"
            >
              Status: {status}
              <X className="h-3 w-3" />
            </button>
          )}
          {payroll && (
            <button
              type="button"
              onClick={() => onPayrollChange(null)}
              className="border-border bg-muted/60 text-foreground hover:bg-muted inline-flex items-center gap-1 rounded-md border px-2 py-0.5"
            >
              Payroll: {payroll.replace("_", " ")}
              <X className="h-3 w-3" />
            </button>
          )}
          {facetKeys.length > 0 && (
            <button
              type="button"
              onClick={onClearFacet}
              className="border-border bg-muted/60 text-foreground hover:bg-muted inline-flex items-center gap-1 rounded-md border px-2 py-0.5"
            >
              {activeFacetChipLabel ?? `${facetLabel ?? "Filter"}: ${facetKeys.join(", ")}`}
              <X className="h-3 w-3" />
            </button>
          )}
          {search.trim() && (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              className="border-border bg-muted/60 text-foreground hover:bg-muted inline-flex items-center gap-1 rounded-md border px-2 py-0.5"
            >
              Search: “{search.trim()}”
              <X className="h-3 w-3" />
            </button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-6 px-2 text-xs"
            onClick={onResetFilters}
          >
            Reset
          </Button>
        </div>
      )}
    </div>
  );
};

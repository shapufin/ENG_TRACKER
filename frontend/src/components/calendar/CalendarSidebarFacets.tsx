import React, { useState } from "react";
import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";
import { FilterChipRow } from "@/components/ui/FilterChipRow";
import { buildFacets, toggleFacet, type FacetSelection } from "./calendarFacets";
import { typeFilters } from "./calendarSidebarUtils";
import type { User } from "@/types";

interface CalendarSidebarFacetsProps {
  users: User[];
  selection: FacetSelection;
  onChange: (selection: FacetSelection) => void;
  showStandby?: boolean;
  showVacation?: boolean;
  showSick?: boolean;
  showRecovery?: boolean;
  showLeave?: boolean;
  onToggleType?: (type: "standby" | "vacation" | "sick" | "recovery_holiday" | "leave") => void;
}

/**
 * Filter disclosure holding:
 * 1. Event Type legend toggles (Vacation, Sick, Standby)
 * 2. Client and tech chips that narrow the calendar to people working on them.
 * Collapsed by default unless filters are applied, saving vertical space for the roster.
 */
export const CalendarSidebarFacets: React.FC<CalendarSidebarFacetsProps> = ({
  users,
  selection,
  onChange,
  showStandby,
  showVacation,
  showSick,
  showRecovery,
  showLeave,
  onToggleType,
}) => {
  const [open, setOpen] = useState(false);
  const { clients, techs } = buildFacets(users);
  const showClients = clients.length > 1;
  const showTechs = techs.length > 1;
  const hasTypeFilters = Boolean(onToggleType);

  if (!showClients && !showTechs && !hasTypeFilters) return null;

  const isTypeFilterActive =
    showStandby === false ||
    showVacation === false ||
    showSick === false ||
    showRecovery === false ||
    showLeave === false;
  const activeCount =
    (selection.client ? 1 : 0) + (selection.tech ? 1 : 0) + (isTypeFilterActive ? 1 : 0);
  const expanded = open || activeCount > 0;

  const typeState = {
    vacation: showVacation ?? true,
    standby: showStandby ?? true,
    sick: showSick ?? true,
    recovery_holiday: showRecovery ?? true,
    leave: showLeave ?? true,
  };

  return (
    <div className="border-border border-b px-2 py-1.5">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={expanded}
        aria-controls="calendar-sidebar-facets"
        className="text-muted-foreground hover:text-foreground flex w-full cursor-pointer items-center justify-between gap-1.5 rounded-md px-1 py-1 text-xs font-bold transition"
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">Filters{activeCount > 0 ? ` (${activeCount})` : ""}</span>
        </span>
        <ChevronDown
          className={cn("h-3.5 w-3.5 shrink-0 transition-transform", expanded && "rotate-180")}
          aria-hidden="true"
        />
      </button>

      {expanded && (
        <div
          id="calendar-sidebar-facets"
          className="mt-1.5 flex flex-col gap-2 pointer-coarse:[&_button]:min-h-11"
        >
          {hasTypeFilters && onToggleType && (
            <div className="flex flex-col gap-1">
              <span className="text-muted-foreground text-xs font-semibold">
                Legend / Event Types
              </span>
              <div className="flex flex-wrap gap-1">
                {typeFilters.map((filter) => {
                  if (filter.key === "leave" && showLeave === undefined) return null;
                  const active = typeState[filter.key];
                  return (
                    <button
                      key={filter.key}
                      type="button"
                      onClick={() => onToggleType(filter.key)}
                      aria-pressed={active}
                      className={cn(
                        "inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium transition",
                        active
                          ? "border-border bg-card text-foreground shadow-card font-semibold"
                          : "border-border text-muted-foreground hover:text-foreground"
                      )}
                    >
                      <span
                        className={cn(
                          "h-1.5 w-1.5 shrink-0 rounded-full",
                          filter.dot,
                          !active && "opacity-40"
                        )}
                      />
                      <span>{filter.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {showClients && (
            <FilterChipRow
              label="Client"
              options={clients}
              selected={selection.client ? [selection.client] : []}
              onToggle={(value) => onChange(toggleFacet(selection, "client", value))}
            />
          )}
          {showTechs && (
            <FilterChipRow
              label="Tech"
              options={techs}
              selected={selection.tech ? [selection.tech] : []}
              onToggle={(value) => onChange(toggleFacet(selection, "tech", value))}
            />
          )}
        </div>
      )}
    </div>
  );
};

import React from "react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Upload, ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";
import { generateMonthOptions, formatMonthLabel } from "@/lib/monthOptions";
import { currentBusinessYear } from "@/lib/date-format-utils";
import { YearPackDialog } from "./YearPackDialog";

interface TicketKPIHeaderProps {
  isFilteredView: boolean;
  selectedMonth: string;
  viewMode: "month" | "year";
  selectedYear: number;
  onViewModeChange: (mode: "month" | "year") => void;
  onYearChange: (year: number) => void;
  onMonthChange: (month: string) => void;
  onUpload: () => void;
  onBack: () => void;
  memberName?: string;
  /** The member whose page is open; omit on the caller's own page. */
  memberId?: number;
  members?: readonly { id: number; name: string }[];
  onMemberChange?: (id: number) => void;
  viewerId?: number;
  /** A leader (or admin) viewing a member may import that member's tickets. */
  canImportForMember?: boolean;
}

export const TicketKPIHeader: React.FC<TicketKPIHeaderProps> = ({
  isFilteredView,
  selectedMonth,
  viewMode,
  selectedYear,
  onViewModeChange,
  onYearChange,
  onMonthChange,
  onUpload,
  onBack,
  memberName,
  memberId,
  members,
  onMemberChange,
  viewerId,
  canImportForMember = false,
}) => {
  const monthOptions = generateMonthOptions();
  const memberIndex = members?.findIndex((member) => member.id === memberId) ?? -1;
  const previous = members?.[memberIndex - 1];
  const next = members?.[memberIndex + 1];
  const currentYear = currentBusinessYear();
  const years = [
    ...new Set([selectedYear, ...Array.from({ length: 6 }, (_, i) => currentYear - i)]),
  ].sort((a, b) => b - a);

  return (
    <div className="flex w-full min-w-0 flex-wrap items-center gap-2 lg:w-auto">
      {isFilteredView && (
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft className="mr-1 h-4 w-4" aria-hidden="true" /> Back to Team
        </Button>
      )}
      {isFilteredView && members && memberIndex >= 0 && onMemberChange && (
        <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto">
          <Select value={String(memberId)} onValueChange={(value) => onMemberChange(Number(value))}>
            <SelectTrigger aria-label="Team member" className="min-w-0 flex-1 sm:w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {members.map((member) => (
                <SelectItem key={member.id} value={String(member.id)}>
                  {member.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            size="control-icon-sm"
            variant="outline"
            className="shrink-0"
            aria-label="Previous member"
            aria-disabled={!previous}
            onClick={() => previous && onMemberChange(previous.id)}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </Button>
          <Button
            size="control-icon-sm"
            variant="outline"
            className="shrink-0"
            aria-label="Next member"
            aria-disabled={!next}
            onClick={() => next && onMemberChange(next.id)}
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      )}
      <div role="group" aria-label="Performance period" className="flex gap-1">
        <Button
          variant={viewMode === "month" ? "default" : "outline"}
          size="control"
          aria-pressed={viewMode === "month"}
          onClick={() => onViewModeChange("month")}
        >
          Monthly
        </Button>
        <Button
          variant={viewMode === "year" ? "default" : "outline"}
          size="control"
          aria-pressed={viewMode === "year"}
          onClick={() => onViewModeChange("year")}
        >
          Yearly
        </Button>
      </div>
      {viewMode === "year" && (
        <Select value={String(selectedYear)} onValueChange={(value) => onYearChange(Number(value))}>
          <SelectTrigger aria-label="Performance year" className="w-28 font-mono tabular-nums">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {years.map((year) => (
              <SelectItem key={year} value={String(year)}>
                {year}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      <Select value={selectedMonth} onValueChange={onMonthChange}>
        <SelectTrigger
          aria-label={viewMode === "year" ? "Evidence month" : "Performance month"}
          className="w-fit max-w-full gap-2"
        >
          {viewMode === "year" && <span className="text-muted-foreground">Evidence month</span>}
          <SelectValue>{formatMonthLabel(selectedMonth)}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {[...new Set([selectedMonth, ...monthOptions])]
            .sort()
            .reverse()
            .map((m) => (
              <SelectItem key={m} value={m}>
                {formatMonthLabel(m)}
              </SelectItem>
            ))}
        </SelectContent>
      </Select>
      <YearPackDialog
        memberId={isFilteredView ? memberId : undefined}
        viewerId={viewerId}
        memberName={isFilteredView ? memberName : undefined}
      />
      {(!isFilteredView || canImportForMember) && (
        <Button variant="outline" size="sm" onClick={onUpload}>
          <Upload className="mr-2 h-4 w-4" aria-hidden="true" />
          {isFilteredView ? "Import for member" : "Import Tickets"}
        </Button>
      )}
    </div>
  );
};

import React from "react";
import { FilterToolbar } from "@/components/ui/FilterToolbar";
import { SearchField } from "@/components/ui/SearchField";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatMonthLabel, generateMonthOptions } from "@/lib/monthOptions";
import type { ReviewStatusFilter } from "../pages/hooks/useTicketKPITeamManagement";

interface TicketKPITeamControlsProps {
  selectedMonth: string;
  onMonthChange: (month: string) => void;
  reviewStatus: ReviewStatusFilter;
  onReviewStatusChange: (status: ReviewStatusFilter) => void;
  search: string;
  onSearchChange: (search: string) => void;
}

export const TicketKPITeamControls: React.FC<TicketKPITeamControlsProps> = ({
  selectedMonth,
  onMonthChange,
  reviewStatus,
  onReviewStatusChange,
  search,
  onSearchChange,
}) => {
  const monthOptions = generateMonthOptions(12);
  if (selectedMonth && !monthOptions.includes(selectedMonth)) {
    monthOptions.unshift(selectedMonth);
  }

  return (
    <>
      <FilterToolbar.Search>
        <SearchField
          aria-label="Search team member"
          placeholder="Search team member..."
          value={search}
          onChange={onSearchChange}
        />
      </FilterToolbar.Search>
      <Select value={selectedMonth || "all"} onValueChange={onMonthChange}>
        <SelectTrigger aria-label="Month" controlSize="md" className="w-full sm:w-44">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All months</SelectItem>
          {monthOptions.map((month) => (
            <SelectItem key={month} value={month}>
              {formatMonthLabel(month)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select value={reviewStatus} onValueChange={onReviewStatusChange}>
        <SelectTrigger aria-label="Review status" controlSize="md" className="w-full sm:w-44">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All statuses</SelectItem>
          <SelectItem value="pending">Not reviewed</SelectItem>
          <SelectItem value="reviewed">Reviewed</SelectItem>
        </SelectContent>
      </Select>
    </>
  );
};

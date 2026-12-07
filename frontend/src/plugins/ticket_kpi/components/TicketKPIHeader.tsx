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
import { YearPackDialog } from "./YearPackDialog";

interface TicketKPIHeaderProps {
  isFilteredView: boolean;
  selectedMonth: string;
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
      <Select value={selectedMonth} onValueChange={onMonthChange}>
        <SelectTrigger aria-label="Reporting month" className="w-full sm:w-44">
          <SelectValue>{formatMonthLabel(selectedMonth)}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {monthOptions.map((month) => (
            <SelectItem key={month} value={month}>
              {formatMonthLabel(month)}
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

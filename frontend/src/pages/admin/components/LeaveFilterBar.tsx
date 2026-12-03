import React from "react";
import { FilterChipRow } from "@/components/ui/FilterChipRow";
import { Filter, Sun } from "lucide-react";
import { FilterToolbar } from "@/components/ui/FilterToolbar";
import { SearchInput, DateRangePickers } from "./filterBarParts";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { User as UserType } from "@/types";

interface LeaveToolbarFiltersProps {
  searchQuery: string;
  onSearchChange: (val: string) => void;
  filterType: "all" | "vacation" | "sick" | "recovery_holiday";
  onTypeChange: (val: "all" | "vacation" | "sick" | "recovery_holiday") => void;
  filterUser: string;
  onUserChange: (val: string) => void;
  users?: UserType[];
  /** Present for HR: narrows the list by the employee's assigned TL. */
  tlFilters?: {
    italianTLs: TlOption[];
    italianTl: string;
    onItalianTlChange: (val: string) => void;
    albanianTLs: TlOption[];
    albanianTl: string;
    onAlbanianTlChange: (val: string) => void;
  };
  dateFrom: string;
  onDateFromChange: (val: string) => void;
  dateTo: string;
  onDateToChange: (val: string) => void;
}

interface TlOption {
  id: number;
  full_name: string;
}

const TlSelect: React.FC<{
  label: string;
  options: TlOption[];
  value: string;
  onChange: (val: string) => void;
}> = ({ label, options, value, onChange }) => (
  <Select value={value} onValueChange={onChange}>
    <SelectTrigger className="w-44" aria-label={label}>
      <SelectValue placeholder={label} />
    </SelectTrigger>
    <SelectContent>
      <SelectItem value="all">{label}</SelectItem>
      {options.map((tl) => (
        <SelectItem key={tl.id} value={String(tl.id)}>
          {tl.full_name}
        </SelectItem>
      ))}
    </SelectContent>
  </Select>
);

const typeOptions = [
  { value: "all", label: "All Types", icon: Filter },
  { value: "vacation", label: "Vacation", icon: Sun },
  { value: "sick", label: "Sick Leave", icon: Sun },
  { value: "recovery_holiday", label: "Recovery Holiday", icon: Sun },
] as const;

/** Search, type, user and date range: the controls that share the table toolbar row with Columns. */
export const LeaveToolbarFilters: React.FC<LeaveToolbarFiltersProps> = ({
  searchQuery,
  onSearchChange,
  filterType,
  onTypeChange,
  filterUser,
  onUserChange,
  users,
  tlFilters,
  dateFrom,
  onDateFromChange,
  dateTo,
  onDateToChange,
}) => {
  return (
    <>
      <FilterToolbar.Search>
        <SearchInput value={searchQuery} onChange={onSearchChange} />
      </FilterToolbar.Search>
      <FilterChipRow<"all" | "vacation" | "sick" | "recovery_holiday">
        label="Type"
        options={[...typeOptions]}
        selected={[filterType]}
        onToggle={onTypeChange}
      />
      <Select value={filterUser} onValueChange={onUserChange}>
        <SelectTrigger className="w-44">
          <SelectValue placeholder="All Users" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All Users</SelectItem>
          {users?.map((u: UserType) => (
            <SelectItem key={u.id} value={String(u.id)}>
              {u.first_name} {u.last_name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {tlFilters && (
        <>
          <TlSelect
            label="All Managers"
            options={tlFilters.italianTLs}
            value={tlFilters.italianTl}
            onChange={tlFilters.onItalianTlChange}
          />
          <TlSelect
            label="All Line Managers"
            options={tlFilters.albanianTLs}
            value={tlFilters.albanianTl}
            onChange={tlFilters.onAlbanianTlChange}
          />
        </>
      )}
      <div className="w-full sm:w-64">
        <DateRangePickers
          dateFrom={dateFrom}
          onDateFromChange={onDateFromChange}
          dateTo={dateTo}
          onDateToChange={onDateToChange}
        />
      </div>
    </>
  );
};

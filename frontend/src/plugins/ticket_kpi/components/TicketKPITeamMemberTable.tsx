import React, { useMemo, useState } from "react";
import { DataTable } from "@/components/ui/DataTable";
import { Button } from "@/components/ui/button";
import { MOBILE_CARD_QUERY } from "@/components/ui/DataTableCards";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import type { AppColumnDef } from "@/components/ui/tableTypes";
import type { TeamMemberRow } from "../utils/teamCSVExport";
import { FieldsPopulatedBadges } from "./FieldsPopulatedBadges";

interface TicketKPITeamMemberTableProps {
  members: TeamMemberRow[];
  membersWithData: number;
  onMemberClick?: (member: TeamMemberRow) => void;
}

type MemberScope = "all" | "with-data" | "sla-known";

export const TicketKPITeamMemberTable: React.FC<TicketKPITeamMemberTableProps> = ({
  members,
  membersWithData,
  onMemberClick,
}) => {
  const [scope, setScope] = useState<MemberScope>("all");
  const isPhone = useMediaQuery(MOBILE_CARD_QUERY);
  const visibleMembers = useMemo(() => {
    if (scope === "with-data") return members.filter((member) => member.total_tickets > 0);
    if (scope === "sla-known")
      return members.filter((member) => Number.isFinite(member.sla_compliance_pct));
    return members;
  }, [members, scope]);

  const columns = useMemo<AppColumnDef<TeamMemberRow>[]>(() => {
    const memberColumns: AppColumnDef<TeamMemberRow>[] = [
      {
        accessorKey: "name",
        header: "Name",
        cell: ({ row }) => <span className="font-medium">{row.original.name}</span>,
      },
      { accessorKey: "total_tickets", header: "Tickets" },
      {
        accessorKey: "avg_resolution_hours",
        header: "Avg Resolution",
        cell: ({ row }) =>
          row.original.avg_resolution_hours != null
            ? `${row.original.avg_resolution_hours}h`
            : "N/A",
      },
      {
        accessorKey: "sla_compliance_pct",
        header: "SLA %",
        cell: ({ row }) =>
          row.original.sla_compliance_pct != null ? `${row.original.sla_compliance_pct}%` : "N/A",
      },
      {
        id: "fields_populated",
        header: "Fields",
        cell: ({ row }) => <FieldsPopulatedBadges fields={row.original.fields_populated} />,
      },
    ];
    if (onMemberClick) {
      memberColumns.push({
        id: "profile",
        header: "Profile",
        enableSorting: false,
        enableHiding: false,
        cell: ({ row }) =>
          isPhone ? (
            <span>View profile</span>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              aria-label={`View profile for ${row.original.name}`}
              onClick={(event) => {
                event.stopPropagation();
                onMemberClick(row.original);
              }}
            >
              View profile
            </Button>
          ),
      });
    }
    return memberColumns;
  }, [onMemberClick, isPhone]);

  if (members.length === 0) {
    return (
      <p className="text-muted-foreground px-6 pb-6 text-sm">No member data for this month.</p>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-muted-foreground px-4 text-xs tabular-nums">
        {members.length} returned member{members.length !== 1 ? "s" : ""} · {membersWithData} with
        data this month
      </p>
      <DataTable
        columns={columns}
        data={visibleMembers}
        searchColumn="name"
        searchPlaceholder="Search member..."
        pageSize={10}
        onRowClick={onMemberClick}
        emptyMessage="No members match your filters."
        embedded
        toolbarActions={
          <Select value={scope} onValueChange={(value) => setScope(value as MemberScope)}>
            <SelectTrigger aria-label="Member scope" className="w-full sm:w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All members</SelectItem>
              <SelectItem value="with-data">With data</SelectItem>
              <SelectItem value="sla-known">SLA available</SelectItem>
            </SelectContent>
          </Select>
        }
        mobileCard={{
          title: "name",
          hero: "total_tickets",
          meta: [
            "avg_resolution_hours",
            "sla_compliance_pct",
            "fields_populated",
            ...(onMemberClick ? ["profile"] : []),
          ],
        }}
      />
    </div>
  );
};

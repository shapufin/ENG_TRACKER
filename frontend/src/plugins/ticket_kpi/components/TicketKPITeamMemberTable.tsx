import React, { useMemo, useState } from "react";
import { Upload } from "lucide-react";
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
import { toneFillClass, toneTextClass } from "@/components/ui/tone";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { cn } from "@/lib/utils";
import { SLA_WATCH_PCT, slaTone } from "../utils/slaTone";
import type { AppColumnDef } from "@/components/ui/tableTypes";
import type { TeamMemberRow } from "../utils/teamCSVExport";
import { FieldsPopulatedBadges } from "./FieldsPopulatedBadges";

interface TicketKPITeamMemberTableProps {
  members: TeamMemberRow[];
  membersWithData: number;
  onMemberClick?: (member: TeamMemberRow) => void;
  onImportMember?: (member: TeamMemberRow) => void;
  /** Controlled filter, so the figures above the table can set it. */
  scope?: MemberScope;
  onScopeChange?: (scope: MemberScope) => void;
}

export type MemberScope = "all" | "with-data" | "low-sla";

const Bar = ({ ratio, className }: { ratio: number; className: string }) => (
  <span className="bg-muted mt-1 block h-1 w-24 overflow-hidden rounded-full" aria-hidden="true">
    <span
      className={cn("block h-full origin-left rounded-full", className)}
      style={{ transform: `scaleX(${ratio})` }}
    />
  </span>
);

export const TicketKPITeamMemberTable: React.FC<TicketKPITeamMemberTableProps> = ({
  members,
  membersWithData,
  onMemberClick,
  onImportMember,
  scope: controlledScope,
  onScopeChange,
}) => {
  const [ownScope, setOwnScope] = useState<MemberScope>("all");
  const scope = controlledScope ?? ownScope;
  const setScope = onScopeChange ?? setOwnScope;
  const isPhone = useMediaQuery(MOBILE_CARD_QUERY);
  const visibleMembers = useMemo(() => {
    if (scope === "with-data") return members.filter((member) => member.total_tickets > 0);
    if (scope === "low-sla")
      return members.filter(
        (member) =>
          Number.isFinite(member.sla_compliance_pct) && member.sla_compliance_pct! < SLA_WATCH_PCT
      );
    return members;
  }, [members, scope]);

  const maxTickets = Math.max(1, ...members.map((member) => member.total_tickets));

  const columns = useMemo<AppColumnDef<TeamMemberRow>[]>(() => {
    const importButton = (member: TeamMemberRow) =>
      onImportMember && member.total_tickets === 0 ? (
        <Button
          variant="outline"
          size="sm"
          aria-label={`Import for ${member.name}`}
          onClick={(event) => {
            event.stopPropagation();
            onImportMember(member);
          }}
        >
          <Upload className="mr-2 h-4 w-4" aria-hidden="true" />
          Import
        </Button>
      ) : null;
    const memberColumns: AppColumnDef<TeamMemberRow>[] = [
      {
        accessorKey: "name",
        header: "Name",
        cell: ({ row }) => <span className="font-medium">{row.original.name}</span>,
      },
      {
        accessorKey: "total_tickets",
        header: "Tickets",
        cell: ({ row }) => (
          <span className="block tabular-nums">
            <span>{row.original.total_tickets}</span>
            {row.original.total_tickets > 0 && row.original.closed_tickets != null && (
              <span className="text-muted-foreground ml-2 text-xs">
                {row.original.closed_tickets} closed
              </span>
            )}
            <Bar ratio={row.original.total_tickets / maxTickets} className={toneFillClass.info} />
          </span>
        ),
      },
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
        cell: ({ row }) => {
          const { sla_compliance_pct: sla, sla_breached_count: breached } = row.original;
          if (sla == null) return "N/A";
          const tone = slaTone(sla);
          return (
            <span className="block tabular-nums">
              <span className={toneTextClass[tone]}>{sla}%</span>
              {!!breached && (
                <span className="text-muted-foreground ml-2 text-xs">{breached} breached</span>
              )}
              <Bar ratio={Math.min(1, sla / 100)} className={toneFillClass[tone]} />
            </span>
          );
        },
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
            <span className="inline-flex flex-col items-start gap-1">
              {importButton(row.original)}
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
            </span>
          ),
      });
    }
    // Phones: a button of its own in the card footer, not inside the tappable card text.
    if (isPhone && onImportMember) {
      memberColumns.push({
        id: "import",
        header: "Import",
        enableSorting: false,
        enableHiding: false,
        cell: ({ row }) => importButton(row.original),
      });
    }
    return memberColumns;
  }, [onMemberClick, onImportMember, isPhone, maxTickets]);

  if (members.length === 0) {
    return (
      <p className="text-muted-foreground px-6 pb-6 text-sm">No member data for this month.</p>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 px-4">
        <p className="text-muted-foreground text-xs tabular-nums">
          {members.length} returned member{members.length !== 1 ? "s" : ""} · {membersWithData} with
          data this month
        </p>
        {scope !== "all" && (
          <Button variant="outline" size="sm" onClick={() => setScope("all")}>
            Clear filter
          </Button>
        )}
      </div>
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
              <SelectItem value="low-sla">SLA below {SLA_WATCH_PCT}%</SelectItem>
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
          actions: "import",
        }}
      />
    </div>
  );
};

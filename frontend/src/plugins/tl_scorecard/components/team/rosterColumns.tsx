import React from "react";
import { Link } from "react-router-dom";
import { History, NotebookPen, Play } from "lucide-react";
import { UserCell } from "@/components/admin/UserCell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { touchTarget } from "@/components/ui/controlSurface";
import type { DataTableCardSpec } from "@/components/ui/DataTableCards";
import type { AppColumnDef } from "@/components/ui/tableTypes";
import { toneSurfaceClass, toneTextClass } from "@/components/ui/tone";
import { cn } from "@/lib/utils";
import { toDays } from "@/pages/admin/hooks/leaveBalanceFilters";
import type { TeamMemberSummary } from "../../types/tlScorecard";
import { EprStepper, GovernanceBadges, NextOneOnOne } from "./RosterCells";
import {
  SENIORITY_LABELS,
  formatWage,
  isOneOnOneDue,
  recordsHref,
  wageUnavailableReason,
} from "./teamMeta";

const WAGE_SHORT_REASON = {
  missing: "No wage",
  conflict: "Conflict",
  unavailable: "Unavailable",
} as const;

export const TEAM_CARD: DataTableCardSpec = {
  title: "full_name",
  meta: ["seniority_level", "leave_available", "epr", "next_one_on_one", "governance", "wage"],
  actions: "actions",
};

export const buildRosterColumns = (
  onLogMeeting: (member: TeamMemberSummary) => void,
  showWages: boolean,
  canHold: boolean
): AppColumnDef<TeamMemberSummary>[] => [
  {
    id: "full_name",
    size: 200,
    accessorKey: "full_name",
    header: "Employee",
    cell: ({ row }) => (
      <UserCell
        name={row.original.full_name}
        subtitle={[row.original.code, row.original.email].filter(Boolean).join(" · ")}
      />
    ),
  },
  {
    id: "seniority_level",
    size: 90,
    header: "Seniority",
    meta: { priority: 3 },
    cell: ({ row }) => {
      const level = row.original.seniority_level;
      return level ? (
        <Badge variant="outline" className={cn("text-xs font-normal", toneSurfaceClass.info)}>
          {SENIORITY_LABELS[level] ?? level}
        </Badge>
      ) : (
        // Quiet in the table; the phone card has its own "Seniority" label to fill.
        <span className="text-muted-foreground text-xs md:sr-only">Unset</span>
      );
    },
  },
  {
    id: "leave_available",
    size: 80,
    header: "Leave left",
    cell: ({ row }) => {
      const days = toDays(row.original.leave.available_days);
      return <span className="tabular-nums">{days === null ? "—" : `${days} d`}</span>;
    },
  },
  {
    id: "epr",
    size: 90,
    header: "EPR",
    cell: ({ row }) => <EprStepper member={row.original} />,
  },
  {
    id: "next_one_on_one",
    size: 150,
    header: "Next 1-on-1",
    cell: ({ row }) => <NextOneOnOne member={row.original} />,
  },
  {
    id: "governance",
    size: 100,
    header: "Governance",
    cell: ({ row }) => <GovernanceBadges member={row.original} />,
  },
  {
    // Never auto-hidden: "Show pay" must have something to show.
    id: "wage",
    size: 90,
    header: "Wage",
    cell: ({ row }) => {
      const text = formatWage(row.original.wage.gross_monthly);
      const reason = wageUnavailableReason(row.original.wage.status);
      if (text) {
        return (
          <span className="tabular-nums">
            {showWages ? (
              text
            ) : (
              <>
                <span aria-hidden="true">••••••</span>
                <span className="sr-only">Hidden</span>
              </>
            )}
          </span>
        );
      }
      const status = row.original.wage.status;
      if (status === "ok" || !reason) {
        return (
          <span className="text-muted-foreground">
            <span aria-hidden="true">—</span>
            <span className="sr-only">No wage</span>
          </span>
        );
      }
      return (
        <span
          className={cn(
            "text-xs",
            status === "conflict" ? toneTextClass.warning : "text-muted-foreground"
          )}
          title={reason}
        >
          {WAGE_SHORT_REASON[status]}
          <span className="sr-only">: {reason}</span>
        </span>
      );
    },
  },
  {
    // Always visible (not the hover pill): holding a 1-on-1 is the leader's most common action here.
    id: "actions",
    header: "Actions",
    size: 200,
    meta: { actionsDisplay: "column" },
    cell: ({ row }) => (
      <div className="flex items-center justify-end gap-1">
        <Button
          type="button"
          variant={isOneOnOneDue(row.original) ? "default" : "outline"}
          size="control-xs"
          className={cn("whitespace-nowrap", touchTarget)}
          aria-label={`${canHold ? "Start 1-on-1" : "Log meeting"} with ${row.original.full_name}`}
          onClick={(event) => {
            event.stopPropagation();
            onLogMeeting(row.original);
          }}
        >
          {canHold ? (
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <NotebookPen className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {canHold ? "Start 1-on-1" : "Log meeting"}
        </Button>
        <Button asChild variant="ghost" size="control-xs" className={touchTarget}>
          <Link
            to={recordsHref(row.original)}
            aria-label={`Records for ${row.original.full_name}`}
            onClick={(event) => event.stopPropagation()}
          >
            <History className="h-3.5 w-3.5" aria-hidden="true" />
            Records
          </Link>
        </Button>
      </div>
    ),
  },
];

import React, { useMemo } from "react";
import { Link } from "react-router-dom";
import { UsersRound } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import type { AppColumnDef } from "@/components/ui/tableTypes";
import { GlassCard } from "@/components/ui/GlassCard";
import { UserAvatar } from "@/components/calendar/UserAvatar";
import type { HbprLeaderRow } from "../../types/tlScorecard";
import { avatarSeed } from "../avatarSeed";
import { LeaderEprNotes } from "./LeaderEprNotes";
import {
  CADENCE_STATUS_LABELS,
  CADENCE_STATUS_TONE,
  cadenceLabel,
  formatDate,
  nextMeetingSlot,
} from "./hbprMeta";
import { plural } from "@/lib/plural";
import { CardHeaderBand } from "@/components/ui/CardBands";

const EprCell: React.FC<{ label: string; recorded: boolean }> = ({ label, recorded }) => (
  <Badge variant={recorded ? "success" : "warning"} className="whitespace-nowrap">
    {label}: {recorded ? "logged" : "not logged"}
  </Badge>
);

/** The next slot's date, with "This month" and a not-done chip so it never reads as held. */
const NextMeetingCell: React.FC<{ leader: HbprLeaderRow }> = ({ leader }) => {
  const slot = nextMeetingSlot(leader.next_due_on, leader.cadence_status);
  return (
    <div className="flex flex-col items-start gap-1">
      <span className="whitespace-nowrap tabular-nums">{formatDate(leader.next_due_on)}</span>
      {slot && (
        <span className="flex flex-wrap items-center gap-1 text-xs font-normal">
          {/* "Next meeting" is the column header; repeating it here adds nothing. */}
          {slot.label !== "Next meeting" && (
            <span className="text-muted-foreground">{slot.label}</span>
          )}
          {/* The State column already says Overdue. */}
          {slot.tone !== "destructive" && <Badge variant={slot.tone}>{slot.chip}</Badge>}
        </span>
      )}
    </div>
  );
};

/** The gaps the attention cards count, so a card leads to exactly its Line Managers. */
const GAPS = {
  cadence_overdue: {
    label: "Squad Meetings overdue",
    has: (row: HbprLeaderRow) => row.cadence_status === "overdue",
  },
  cadence_due: {
    label: "Squad Meetings due now",
    has: (row: HbprLeaderRow) => row.cadence_status === "due",
  },
  cadence_missing: {
    label: "Cadence not set",
    has: (row: HbprLeaderRow) => row.cadence_missing,
  },
  epr_mid_year: {
    label: "Mid-year EPR not logged",
    has: (row: HbprLeaderRow) => !row.epr_mid_year,
  },
  epr_year_end: {
    label: "Year-end EPR not logged",
    has: (row: HbprLeaderRow) => !row.epr_year_end,
  },
};

interface AssignedLeadersTableProps {
  /** One of GAPS, from the address; anything else shows everyone. */
  gap?: string | null;
  leaders: HbprLeaderRow[];
  /** Reporting year, for the per-leader records/evidence deep links. */
  year: number;
}

/** Assigned Line Managers: one DataTable (desktop table, phone cards below md). */
export const AssignedLeadersTable: React.FC<AssignedLeadersTableProps> = ({
  leaders,
  year,
  gap = null,
}) => {
  const columns = useMemo<AppColumnDef<HbprLeaderRow>[]>(
    () => [
      {
        id: "leader",
        accessorKey: "name",
        header: "Line Manager",
        size: 220,
        cell: ({ row }) => (
          <div className="flex min-w-0 items-center gap-2.5">
            <UserAvatar
              name={row.original.name}
              size="sm"
              colorSeed={avatarSeed(row.original.name)}
            />
            <LeaderEprNotes
              leader={row.original}
              year={year}
              className="hover:text-primary max-w-[14rem] truncate text-left underline-offset-4 hover:underline"
            />
          </div>
        ),
      },
      {
        id: "team",
        accessorKey: "team_size",
        header: "Members",
        size: 110,
        cell: ({ row }) => (
          <span className="whitespace-nowrap tabular-nums">
            {plural(row.original.team_size, "member", "members")}
          </span>
        ),
      },
      {
        id: "cadence",
        accessorKey: "cadence",
        header: "Cadence",
        size: 130,
        cell: ({ row }) => cadenceLabel(row.original.cadence, row.original.cadence_display),
      },
      {
        id: "last_meeting",
        accessorKey: "last_meeting_on",
        header: "Last meeting held",
        size: 150,
        cell: ({ row }) => (
          <span className="whitespace-nowrap tabular-nums">
            {formatDate(row.original.last_meeting_on)}
          </span>
        ),
      },
      {
        id: "next_meeting",
        accessorKey: "next_due_on",
        header: "Next meeting",
        size: 180,
        cell: ({ row }) => <NextMeetingCell leader={row.original} />,
      },
      {
        id: "epr",
        header: "EPR log",
        size: 230,
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex flex-wrap gap-1.5">
            <EprCell label="Mid-year" recorded={row.original.epr_mid_year} />
            <EprCell label="Year-end" recorded={row.original.epr_year_end} />
          </div>
        ),
      },
      {
        id: "state",
        accessorKey: "cadence_status",
        header: "State",
        size: 130,
        cell: ({ row }) => (
          <Badge
            variant={CADENCE_STATUS_TONE[row.original.cadence_status]}
            className="whitespace-nowrap"
          >
            {CADENCE_STATUS_LABELS[row.original.cadence_status]}
          </Badge>
        ),
      },
      {
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        size: 150,
        enableSorting: false,
        // The Squad Meeting view is the row's one action: a decision control stays
        // in its own column, never behind the hover pill.
        meta: { actionsDisplay: "column" },
        cell: ({ row }) => (
          <Button variant="outline" size="sm" asChild>
            <Link
              to={`/hbpr?view=evidence&year=${year}&leader=${row.original.id}`}
              aria-label={`Open Squad Meeting for ${row.original.name}`}
            >
              Squad Meeting
            </Link>
          </Button>
        ),
      },
    ],
    [year]
  );

  const filter = gap && Object.hasOwn(GAPS, gap) ? GAPS[gap as keyof typeof GAPS] : null;
  const shown = filter ? leaders.filter(filter.has) : leaders;

  if (leaders.length === 0) {
    return (
      <GlassCard animateOnMount={false} className="p-0">
        <EmptyState
          icon={UsersRound}
          title="No Line Managers assigned yet"
          description="An administrator assigns Line Managers to an HBPR from the HBPR assignments page."
          className="py-10"
        />
      </GlassCard>
    );
  }

  return (
    <section aria-label="Assigned Line Managers" className="space-y-3">
      <GlassCard animateOnMount={false} className="overflow-hidden p-0">
        <CardHeaderBand
          title="Assigned Line Managers"
          actions={
            <span className="text-muted-foreground text-xs">
              {plural(leaders.length, "Line Manager", "Line Managers")}
            </span>
          }
        />
        {filter && (
          <p className="border-border flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-2 text-sm">
            {shown.length} of {plural(leaders.length, "Line Manager", "Line Managers")}:{" "}
            {filter.label}
            <Link
              to={`/hbpr?view=leaders&year=${year}`}
              className="text-primary inline-flex min-h-6 items-center text-xs font-medium underline-offset-4 hover:underline"
            >
              Show all
            </Link>
          </p>
        )}
        <DataTable
          embedded
          columns={columns}
          data={shown}
          getRowId={(leader) => String(leader.assignment_id)}
          emptyMessage="No Line Managers assigned yet"
          mobileCard={{
            title: "leader",
            status: "state",
            meta: ["team", "cadence", "last_meeting", "next_meeting", "epr"],
            actions: "actions",
          }}
        />
      </GlassCard>
    </section>
  );
};

import React, { useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Ban, CheckCircle2, ChevronRight, ExternalLink, SkipForward, Users } from "lucide-react";
import { toast } from "sonner";
import { useNavigate } from "react-router-dom";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { usePermissions } from "@/context/PermissionContext";
import { useAuth } from "@/hooks/useAuth";
import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import { cn } from "@/lib/utils";
import { meetingsService } from "../../services/meetingsService";
import { toneTextClass } from "@/components/ui/tone";
import type { HbprEvidence, Meeting, SquadMeetingRow } from "../../types/tlScorecard";
import { PageNav } from "../hbpr/PageNav";
import { AttendedEmployees } from "../partnership/AttendedEmployees";
import { LoadingBlock } from "../LoadingBlock";
import { meetingPath } from "../meetings/meetingMeta";
import { MinutesDeadline } from "../meetings/MinutesDeadline";
import { RECORD_CONFIGS } from "../records/recordKinds";
import { StateBadge } from "../records/StateBadge";
import { useRecordActions } from "../records/useRecordActions";
import { SCORECARD_CARD_CLASS } from "../scorecard/primitives";

const CONFIG = RECORD_CONFIGS.find((config) => config.key === "meetings")!;
const PAGE_SIZE = 25; // the server's default
const HEADING = "squad-history";

const STATES = {
  held: { label: "Held", tone: "success", icon: CheckCircle2 },
  cancelled: { label: "Cancelled", tone: "warning", icon: Ban },
  skipped: { label: "Skipped", tone: "neutral", icon: SkipForward },
} as const;

/** "3 of 4 present": the squad only, never the HBPR or PM listed as guests. */
const presence = (row: SquadMeetingRow) => {
  const members = row.attendance?.filter((person) => person.role === "member") ?? [];
  if (!members.some((person) => person.attended !== null)) return "Attendance not recorded";
  return `${members.filter((person) => person.attended).length} of ${members.length} present`;
};

const ROW_LAYOUT = "flex flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-3";
const DATE = "w-24 shrink-0 text-sm font-medium tabular-nums";

const OpenRow: React.FC<{
  date: string;
  /** Tells apart rows of one date: the Line Manager, the team of an old per-team meeting. */
  who?: string;
  describedBy?: string;
  onOpen: () => void;
  children: React.ReactNode;
}> = ({ date, who, describedBy, onOpen, children }) => (
  <button
    type="button"
    aria-label={`Open squad meeting of ${formatDateDDMMYYYY(date)}${who ? `, ${who}` : ""}`}
    aria-describedby={describedBy}
    onClick={onOpen}
    className={cn(
      ROW_LAYOUT,
      "hover:bg-muted/40 focus-visible:ring-ring w-full cursor-pointer text-left focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset"
    )}
  >
    <span className={DATE}>{formatDateDDMMYYYY(date)}</span>
    {children}
    <ChevronRight className="text-muted-foreground ml-auto h-4 w-4 shrink-0" aria-hidden="true" />
  </button>
);

interface SquadHistoryProps {
  /** Null = every Line Manager the viewer may read (the HBPR). */
  leaderId: number | null;
  /** The reporting year. Give the component a `key` with it, so paging starts over. */
  year: number;
  /** For the reference link and attendees of an earlier entry, which the history rows lack. */
  evidence: HbprEvidence[];
}

/** Drafts first, then one history: shared meetings, earlier entries and skipped slots. */
export const SquadHistory: React.FC<SquadHistoryProps> = ({ leaderId, year, evidence }) => {
  const [page, setPage] = useState(1);
  const navigate = useNavigate();
  const { user } = useAuth();
  const { isAdmin, isSuperuser } = usePermissions();
  const isStaff = isAdmin || isSuperuser;
  const viewer = useMemo(
    () => ({ userId: user?.id ?? null, isStaff, canReview: isStaff }),
    [user?.id, isStaff]
  );
  const { view, dialogs } = useRecordActions(viewer);

  // Under "records", so whatever refreshes a meeting refreshes these too.
  const history = useQuery({
    queryKey: ["tl-scorecard", "records", "squad-meetings", leaderId, year, page],
    queryFn: () => meetingsService.squadMeetings({ leader: leaderId, year, page }),
    placeholderData: keepPreviousData,
  });
  const meetings = useQuery({
    queryKey: ["tl-scorecard", "records", "meetings"],
    queryFn: CONFIG.fetch,
  });
  const overview = useQuery({
    queryKey: ["tl-scorecard", "records", "meeting-overview"],
    queryFn: meetingsService.overview,
    staleTime: 0,
    meta: { silentError: true },
  });

  const own = (meetings.data ?? []) as Meeting[];
  const drafts = own
    .filter(
      (row) =>
        row.meeting_type === "team_meeting" &&
        !row.shared_at &&
        !row.finalised_at && // released: it is in the history
        row.organizer === leaderId &&
        row.occurred_on.startsWith(`${year}-`)
    )
    .sort((a, b) => b.occurred_on.localeCompare(a.occurred_on));
  const rows = history.data?.results ?? [];
  const figures = overview.data?.meetings ?? {};

  const nameOf = (row: SquadMeetingRow) => {
    const team = own.find((meeting) => meeting.id === row.id)?.team_name;
    const leader = leaderId === null ? row.leader_name : "";
    return team ? `${leader} (${team})`.trim() : leader;
  };

  /** The author's report was released, but the squad only gets it with Share. */
  const owedToSquad = (id: number) => {
    const meeting = own.find((row) => row.id === id);
    return Boolean(meeting?.finalised_at && !meeting.shared_at && meeting.organizer === user?.id);
  };

  const openMeeting = (id: number, leader: number) => {
    const meeting = own.find((row) => row.id === id);
    if (meeting) view(CONFIG, meeting);
    // Only its author has a page to fall back to.
    else if (leader === user?.id) void navigate(meetingPath(id));
    else {
      void meetings.refetch();
      toast.error("Could not open this meeting. Please try again.");
    }
  };

  const renderRow = (row: SquadMeetingRow) => {
    const state = STATES[row.status];
    const who = leaderId === null && <span className="text-sm">{row.leader_name}</span>;
    if (row.source === "meeting") {
      return (
        <OpenRow
          date={row.date}
          who={nameOf(row)}
          describedBy={`${HEADING}-presence-${row.id}`}
          onOpen={() => openMeeting(row.id, row.leader)}
        >
          {who}
          <StateBadge {...state} />
          {owedToSquad(row.id) && (
            <span className={cn("text-xs font-medium", toneTextClass.warning)}>
              Not shared with your squad
            </span>
          )}
          <span id={`${HEADING}-presence-${row.id}`} className="text-muted-foreground text-xs">
            {presence(row)}
          </span>
          {figures[String(row.id)] && <MinutesDeadline row={figures[String(row.id)]} />}
          {row.shared_summary && (
            <span className="text-muted-foreground line-clamp-2 w-full text-xs break-words whitespace-pre-line">
              {row.shared_summary}
            </span>
          )}
        </OpenRow>
      );
    }
    const entry = row.source === "earlier" ? evidence.find((item) => item.id === row.id) : null;
    const link = entry?.reference_url;
    const attended = entry?.attended_employees ?? [];
    const hasNotes = Boolean(row.shared_summary || row.action_items || link || attended.length);
    return (
      <div className={ROW_LAYOUT}>
        <span className={DATE}>{formatDateDDMMYYYY(row.date)}</span>
        {who}
        <StateBadge {...state} />
        {row.source === "earlier" && (
          <span className="text-muted-foreground text-xs">
            Logged before squad meetings; attendance not recorded
          </span>
        )}
        {row.cancel_reason && (
          <p className="text-muted-foreground w-full text-xs break-words whitespace-pre-line">
            Reason: {row.cancel_reason}
          </p>
        )}
        {hasNotes && (
          <details className="w-full text-sm">
            <summary className="text-primary min-h-6 w-fit cursor-pointer text-xs font-medium">
              Show notes
            </summary>
            <div className="mt-2 space-y-2">
              {row.shared_summary && (
                <p className="break-words whitespace-pre-line">{row.shared_summary}</p>
              )}
              <AttendedEmployees employees={entry?.attended_employees} />
              {row.action_items && (
                <p className="text-muted-foreground text-xs break-words whitespace-pre-line">
                  Action items: {row.action_items}
                </p>
              )}
              {link && (
                <a
                  href={link}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="text-primary inline-flex min-h-6 items-center gap-1.5 text-xs font-medium underline-offset-4 hover:underline"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  Reference
                </a>
              )}
            </div>
          </details>
        )}
      </div>
    );
  };

  const renderBody = () => {
    if (history.isError) {
      return (
        <ErrorCard
          title="Could not load the meeting history"
          onRetry={() => void history.refetch()}
        />
      );
    }
    if (!history.data)
      return <LoadingBlock label="Loading the meeting history…" className="h-32" />;
    const shownDrafts = page === 1 ? drafts : [];
    if (rows.length === 0 && shownDrafts.length === 0) {
      return (
        <div className={cn(SCORECARD_CARD_CLASS, "p-0")}>
          <EmptyState
            icon={Users}
            size="sm"
            title="No squad meetings yet"
            description="Meetings you hold or skip are listed here."
          />
        </div>
      );
    }
    return (
      <>
        <ul className={cn(SCORECARD_CARD_CLASS, "divide-line-subtle divide-y overflow-hidden p-0")}>
          {shownDrafts.map((draft) => (
            <li key={`draft-${draft.id}`}>
              <OpenRow date={draft.occurred_on} onOpen={() => view(CONFIG, draft)}>
                <StateBadge {...CONFIG.state(draft)} label="Minutes not shared yet" />
                {figures[String(draft.id)] && <MinutesDeadline row={figures[String(draft.id)]} />}
              </OpenRow>
            </li>
          ))}
          {rows.map((row) => (
            <li key={`${row.source}-${row.id}`}>{renderRow(row)}</li>
          ))}
        </ul>
        {history.data.count > PAGE_SIZE && (
          <PageNav
            page={page}
            pageSize={PAGE_SIZE}
            total={history.data.count}
            onPageChange={setPage}
            noun="entries"
          />
        )}
      </>
    );
  };

  return (
    <section aria-labelledby={HEADING} className="space-y-3">
      <h2 id={HEADING} className="text-base font-semibold tracking-tight">
        Meeting history
      </h2>
      {renderBody()}
      {dialogs}
    </section>
  );
};

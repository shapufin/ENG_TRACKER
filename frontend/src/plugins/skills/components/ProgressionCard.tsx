/**
 * Team skill progression for the TL scorecard. Read-only, display only.
 *
 * Mounted by plugins/tlScorecardRoute.tsx with `tlId` and `year`. Renders
 * nothing when the leader is invalid (400) or the viewer lacks access (403).
 */
import { surface } from "@/components/ui/surface";
import React, { useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  GraduationCap,
  TrendingUp,
} from "lucide-react";
import { UserAvatar } from "@/components/calendar/UserAvatar";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/Chip";
import { toneSurfaceClass, toneTextClass } from "@/components/ui/tone";
import { cn } from "@/lib/utils";
import { useProgression } from "../hooks/useSkillsQueries";
import type { ProgressionMember } from "../services/skillsService";
import { ProgressionMemberDialog } from "./ProgressionMemberDialog";

export interface ProgressionCardProps {
  tlId: number;
  year: number;
}

type Filter = "all" | "activity" | "certified";

const statusOf = (error: unknown): number | undefined =>
  (error as { response?: { status?: number } })?.response?.status;

/** A member is active when the progression log has a change for them in the year. */
const isActive = (member: ProgressionMember) => (member.events?.length ?? 0) > 0;

const MemberRow: React.FC<{
  member: ProgressionMember;
  onOpen: (member: ProgressionMember) => void;
}> = ({ member, onOpen }) => {
  const displayName = member.full_name || member.name || `Member ${member.user_id}`;
  const username = member.username || member.name || "";
  return (
    <li className="border-line-subtle border-t first:border-t-0">
      <button
        type="button"
        onClick={() => onOpen(member)}
        className="hover:bg-muted/50 flex min-h-11 w-full items-center justify-between gap-3 px-4 py-2.5 text-left focus-visible:outline-2 focus-visible:-outline-offset-2"
      >
        <span className="flex min-w-0 items-center gap-3">
          <UserAvatar size="sm" colorSeed={member.user_id} name={displayName} />
          <span className="min-w-0">
            <span className="text-foreground block truncate text-sm font-medium">
              {displayName}
              {username && (
                <span className="text-muted-foreground font-normal">{` @${username}`}</span>
              )}
            </span>
            <span className="text-muted-foreground block truncate text-xs">
              {member.first_rating_date
                ? `History starts ${member.first_rating_date}`
                : "No baseline snapshot yet"}
            </span>
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-3 text-xs tabular-nums">
          <span
            className={cn(
              "text-muted-foreground inline-flex items-center gap-1",
              member.gains > 0 && toneTextClass.success
            )}
          >
            {member.gains > 0 && <TrendingUp aria-hidden="true" className="size-3.5" />}
            {`+${member.gains} gained · ${member.drops} dropped`}
          </span>
          <ChevronRight aria-hidden="true" className="text-muted-foreground size-4" />
        </span>
      </button>
    </li>
  );
};

export const ProgressionCard: React.FC<ProgressionCardProps> = ({ tlId, year }) => {
  const periodStart = `${year}-01-01`;
  const periodEnd = `${year}-12-31`;
  const query = useProgression(tlId, periodStart, periodEnd);
  const panelId = useId();
  const [expanded, setExpanded] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  const status = statusOf(query.error);
  if (query.isError && (status === 403 || status === 400)) {
    return null;
  }

  const data = query.data;
  const members = data?.members ?? [];
  const totalCount = members.length;
  const activeCount = members.filter(isActive).length;
  const activityMembers = members.filter(isActive);
  const certifiedMembers = members.filter((m) => m.certified > 0);
  const visible =
    filter === "activity" ? activityMembers : filter === "certified" ? certifiedMembers : members;
  const sorted = [...visible].sort((a, b) => b.gains - a.gains || a.user_id - b.user_id);
  const topMember = [...members].sort((a, b) => b.gains - a.gains)[0];
  // Kept after close so the dialog can animate out and hand focus back to the row.
  const selected = members.find((m) => m.user_id === selectedId) ?? null;
  // Any change, baseline rating or sampled month average counts as ratings: a rating can rise and
  // be deleted before any month end, and a team may only have ratings from earlier years.
  const hasRatings =
    data !== undefined &&
    (data.summary.gains > 0 ||
      data.summary.drops > 0 ||
      members.some(
        (m) =>
          (m.events?.length ?? 0) > 0 ||
          (m.baseline_skills?.length ?? 0) > 0 ||
          m.monthly_average.some((p) => p.value !== null)
      ));

  return (
    <section
      className={cn(surface.card, surface.cardRaised, "text-card-foreground overflow-hidden")}
    >
      <div className="border-border bg-muted/50 flex flex-wrap items-center justify-between gap-3 border-b px-4 py-2.5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className={cn(
                "inline-flex size-8 shrink-0 items-center justify-center rounded-md",
                toneSurfaceClass.info
              )}
            >
              <GraduationCap aria-hidden="true" className="size-4" />
            </span>
            <div>
              <p className="text-foreground text-sm font-semibold">{`Skill progression, ${year}`}</p>
              <p className="text-muted-foreground text-xs">
                Progression cohort (includes linked Line Managers)
              </p>
            </div>
          </div>
          {data && (
            <p className="text-muted-foreground text-xs">
              {`${activeCount}/${totalCount} active`}
              {topMember &&
                topMember.gains > 0 &&
                ` · Top progress: ${topMember.full_name || topMember.name} (+${topMember.gains})`}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {data && hasRatings && (
            <>
              <p className="text-xs tabular-nums">
                <span
                  className={cn("font-semibold", data.summary.gains > 0 && toneTextClass.success)}
                >
                  {`+${data.summary.gains} gained`}
                </span>
                <span className="text-muted-foreground">{` · ${data.summary.drops} dropped · ${data.summary.certified} certified in ${year}`}</span>
              </p>
              <span className="border-line-subtle h-4 border-l" aria-hidden="true" />
              <Link
                to="/skills"
                className="text-primary inline-flex min-h-11 items-center gap-1 text-xs font-semibold hover:underline"
              >
                Skills Matrix
                <ArrowUpRight aria-hidden="true" className="size-3.5" />
              </Link>
            </>
          )}
          {data && totalCount > 0 && (
            <Button
              variant="outline"
              size="control-xs"
              aria-expanded={expanded}
              aria-controls={panelId}
              onClick={() => setExpanded((v) => !v)}
            >
              {expanded ? "Collapse" : `Details (${totalCount})`}
              {expanded ? (
                <ChevronUp aria-hidden="true" className="size-3.5" />
              ) : (
                <ChevronDown aria-hidden="true" className="size-3.5" />
              )}
            </Button>
          )}
        </div>
      </div>

      {query.isLoading && (
        <p aria-busy="true" className="text-muted-foreground p-4 text-sm">
          Loading skill progression
        </p>
      )}

      {query.isError && (
        <div className="flex flex-col items-start gap-2 p-4">
          <p className="text-muted-foreground text-sm">Skill progression could not be loaded.</p>
          <button
            type="button"
            onClick={() => query.refetch()}
            className="text-foreground min-h-11 text-sm font-medium underline underline-offset-4"
          >
            Try again
          </button>
        </div>
      )}

      {data && totalCount === 0 && (
        <p className="text-muted-foreground p-4 text-sm">No team members to show for {year}.</p>
      )}

      {data && totalCount > 0 && !hasRatings && (
        <p className="text-muted-foreground p-4 text-sm">No skill ratings recorded in {year}.</p>
      )}

      {data && totalCount > 0 && expanded && (
        <div id={panelId} className="border-line-subtle border-t">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Filter team members">
              <Chip pressed={filter === "all"} onClick={() => setFilter("all")}>
                {`All (${totalCount})`}
              </Chip>
              <Chip pressed={filter === "activity"} onClick={() => setFilter("activity")}>
                {`With activity (${activityMembers.length})`}
              </Chip>
              <Chip pressed={filter === "certified"} onClick={() => setFilter("certified")}>
                {`Certified (${certifiedMembers.length})`}
              </Chip>
            </div>
            <p className="text-muted-foreground text-xs">
              Read-only progression log · click a team member for details
            </p>
          </div>
          <ul>
            {sorted.map((member) => (
              <MemberRow
                key={member.user_id}
                member={member}
                onOpen={(m) => {
                  returnFocusRef.current = document.activeElement as HTMLElement | null;
                  setSelectedId(m.user_id);
                  setDialogOpen(true);
                }}
              />
            ))}
          </ul>
        </div>
      )}

      <ProgressionMemberDialog
        member={selected}
        year={year}
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) window.setTimeout(() => returnFocusRef.current?.focus(), 0);
        }}
      />
    </section>
  );
};

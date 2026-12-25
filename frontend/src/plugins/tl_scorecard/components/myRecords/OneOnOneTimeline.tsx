import React, { useId, useState } from "react";
import { SearchX } from "lucide-react";
import { MeetingMinutes } from "@/components/meetings/MeetingMinutes";
import { UserAvatar } from "@/components/calendar/UserAvatar";
import { EmptyState } from "@/components/ui/EmptyState";
import { GlassCard } from "@/components/ui/GlassCard";
import { SearchField } from "@/components/ui/SearchField";
import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import type { SharedMinutes } from "@/types/meetingMinutes";
import { avatarSeed } from "../avatarSeed";
import type { MyNextOneOnOne } from "../../types/myRecords";

/** The fields every shared-meeting timeline entry has in common. */
export interface TimelineEntry {
  id: number;
  occurred_on: string;
  with_name: string;
  summary: string;
  minutes?: SharedMinutes | null;
  /** Squad meetings name the squad they were held with. */
  team_name?: string;
}

const matches = (entry: TimelineEntry, q: string) =>
  [
    entry.summary,
    entry.with_name,
    entry.team_name ?? "",
    entry.occurred_on,
    formatDateDDMMYYYY(entry.occurred_on),
  ].some((v) => v.toLowerCase().includes(q));

export const OneOnOneTimeline: React.FC<{
  items: TimelineEntry[];
  next?: MyNextOneOnOne | null;
  /** Section heading; defaults to the 1-on-1 list. */
  title?: string;
  emptyText?: string;
}> = ({ items, next = null, title = "1-on-1s", emptyText }) => {
  const [query, setQuery] = useState("");
  const headingId = useId();
  const q = query.trim().toLowerCase();
  const sorted = [...items]
    .sort((a, b) => b.occurred_on.localeCompare(a.occurred_on))
    .filter((o) => !q || matches(o, q));
  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <h2 id={headingId} className="text-lg font-semibold">
        {title}
      </h2>
      {next && (
        <p
          className="bg-surface-sunken rounded-lg border p-3 text-sm"
          data-testid="next-one-on-one"
        >
          Your next 1-on-1 with {next.with_name} is on{" "}
          <time dateTime={next.next_due_on} className="font-medium">
            {formatDateDDMMYYYY(next.next_due_on)}
          </time>
          <span className="text-muted-foreground"> ({next.cadence_display})</span>
        </p>
      )}
      {items.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          {emptyText ?? "Summaries your Line Manager shares will appear here."}
        </p>
      ) : (
        <>
          <SearchField
            aria-label={`Search ${title}`}
            placeholder="Search by keyword or date"
            value={query}
            onChange={setQuery}
          />
          {sorted.length === 0 ? (
            <EmptyState
              icon={SearchX}
              title={`No ${title.toLowerCase()} match`}
              description="Try another keyword or date."
              className="py-8"
            />
          ) : (
            <ul className="border-border ml-3.5 space-y-3 border-l-2 pl-8">
              {sorted.map((o) => (
                <li key={o.id} className="relative">
                  <span className="absolute top-3 -left-[2.95rem]">
                    <UserAvatar name={o.with_name} size="sm" colorSeed={avatarSeed(o.with_name)} />
                  </span>
                  <GlassCard className="space-y-2 p-4">
                    <h3 className="text-sm font-medium">
                      <time dateTime={o.occurred_on}>{formatDateDDMMYYYY(o.occurred_on)}</time>
                      <span className="text-muted-foreground font-normal"> with {o.with_name}</span>
                      {o.team_name && (
                        <span className="text-muted-foreground font-normal"> · {o.team_name}</span>
                      )}
                    </h3>
                    <MeetingMinutes
                      meetingId={o.id}
                      minutes={o.minutes}
                      text={o.summary}
                      headingLevel={4}
                    />
                  </GlassCard>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
};

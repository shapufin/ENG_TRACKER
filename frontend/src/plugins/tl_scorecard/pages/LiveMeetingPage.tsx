import React from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { CalendarX2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { getErrorStatus } from "@/lib/api";
import { MeetingEditor } from "../components/meetings/MeetingEditor";
import { MEETINGS_PATH, meetingKey } from "../components/meetings/meetingMeta";
import { meetingsService } from "../services/meetingsService";

/** `/tl-scorecard/meetings/:id`. The API answers its author only; anybody else gets 403 or 404. */
export const LiveMeetingPage: React.FC = () => {
  const id = Number(useParams().id);
  const query = useQuery({
    queryKey: meetingKey(id),
    queryFn: () => meetingsService.get(id),
    enabled: Number.isInteger(id),
    retry: (count, error) => ![403, 404].includes(getErrorStatus(error) ?? 0) && count < 2,
    meta: { silentError: true },
  });

  if (query.data) return <MeetingEditor key={id} meeting={query.data} />;

  const status = getErrorStatus(query.error);
  if (!Number.isInteger(id) || status === 403 || status === 404) {
    return (
      <EmptyState
        icon={CalendarX2}
        title="This meeting is not available"
        description="It was discarded, or it belongs to another Line Manager."
        action={
          <Button asChild variant="outline" size="control-sm">
            <Link to={MEETINGS_PATH}>Back to meetings</Link>
          </Button>
        }
        className="py-20"
      />
    );
  }
  if (query.isError) {
    return (
      <div className="p-6">
        <ErrorCard
          title="Could not load this meeting"
          message="Check your connection and try again."
          onRetry={() => void query.refetch()}
        />
      </div>
    );
  }
  return (
    <div
      aria-busy="true"
      // ds-allow-hardcode: TL Scorecard page width, as in the existing layout
      className="mx-auto max-w-[1360px] space-y-5 p-6"
    >
      <span className="sr-only">Loading the meeting…</span>
      {["h-14", "h-40", "h-64"].map((height) => (
        <div
          key={height}
          className={`bg-muted/40 animate-pulse rounded-xl border motion-reduce:animate-none ${height}`}
        />
      ))}
    </div>
  );
};

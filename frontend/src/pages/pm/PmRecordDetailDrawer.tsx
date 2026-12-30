import { useEffect, type MutableRefObject } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation } from "react-router-dom";
import { Lock } from "lucide-react";
import { MeetingMinutes } from "@/components/meetings/MeetingMinutes";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { getErrorStatus } from "@/lib/api";
import { formatShortDateRange } from "@/lib/pmLeaveUtils";
import {
  PM_RECORD_TYPE_LABELS,
  pmScorecardService,
  type PmGovernanceKind,
  type PmGovernanceRecord,
} from "@/services/pmScorecardService";
import { pmWorkspaceService } from "@/services/pmWorkspaceService";
import { PmEmployeeDrawer } from "./PmEmployeeDrawer";

const METADATA_LABELS: Record<string, string> = {
  idle_week: "Idle week",
  resolved_on: "Resolved on",
  absence_dates: "Absence date",
  addressed_on: "Addressed on",
  period: "Period",
  recipient: "Recipient",
  closed_on: "Closed on",
  decided_on: "Decided on",
};

/** The heading of `shared_summary` per kind. A kind without an entry has no text of its own. */
const SUMMARY_HEADINGS: Partial<Record<PmGovernanceKind, string>> = {
  meeting: "Shared summary",
  idle: "Productivity task",
  pip: "Shared notes",
};

interface PmRecordDetailDrawerProps {
  record: PmGovernanceRecord | null;
  onOpenChange: (open: boolean) => void;
  returnFocusRef?: MutableRefObject<HTMLElement | null>;
}

export function PmRecordDetailDrawer({
  record,
  onOpenChange,
  returnFocusRef,
}: PmRecordDetailDrawerProps) {
  const origin = { from: "scorecard", search: useLocation().search };
  const open = record !== null;
  const detailQuery = useQuery({
    queryKey: ["pm", "scorecard", "record", record?.kind, record?.record_id],
    queryFn: () => pmScorecardService.getRecordDetail(record!.kind, record!.record_id),
    enabled: open,
  });

  // A 403 or 404 means access ended (role or sharing): the loaded copies must go too.
  const queryClient = useQueryClient();
  const status = getErrorStatus(detailQuery.error);
  const unavailable = open && (status === 403 || status === 404);
  useEffect(() => {
    if (!unavailable) return;
    void queryClient.invalidateQueries({ queryKey: ["pm", "scorecard", "records"] });
    void queryClient.invalidateQueries({ queryKey: ["pm", "scorecard", "overview"] });
  }, [unavailable, queryClient]);

  const resolved = unavailable ? null : (detailQuery.data ?? record);
  const canOpenPerson = resolved?.is_person_employee === true && resolved.person_id != null;
  const personTeamQuery = useQuery({
    queryKey: ["pm", "workspace", "line-managers", resolved?.line_manager_id, "team"],
    queryFn: () => pmWorkspaceService.getLineManagerTeam(resolved!.line_manager_id),
    enabled: open && canOpenPerson,
  });
  const personMember =
    personTeamQuery.data?.results.find((member) => member.id === resolved?.person_id) ?? null;
  const metadataEntries = resolved
    ? Object.entries(resolved.metadata ?? {}).filter(
        ([key, value]) => Boolean(value) && key in METADATA_LABELS
      )
    : [];
  // A meeting always says whether its minutes were shared; other kinds show text only when there is some.
  const summaryHeading =
    resolved && (resolved.kind === "meeting" || resolved.shared_summary)
      ? SUMMARY_HEADINGS[resolved.kind]
      : undefined;
  const isSquadMeeting = resolved?.kind === "meeting" && resolved.subtype === "team_meeting";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        side="right"
        size="panel-md"
        onCloseAutoFocus={(event) => {
          const el = returnFocusRef?.current;
          if (!el) return;
          event.preventDefault();
          returnFocusRef.current = null;
          el.focus();
        }}
      >
        {unavailable ? (
          <>
            <DialogHeader bordered={false} className="space-y-1 pr-6">
              <DialogTitle className="text-lg font-semibold">
                This record is no longer available to you
              </DialogTitle>
              <DialogDescription className="text-muted-foreground text-xs">
                Close this panel to go back to the list.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="mt-auto">
              <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
                Close
              </Button>
            </DialogFooter>
          </>
        ) : resolved ? (
          <>
            <DialogHeader bordered={false} className="space-y-1 pr-6">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline" className="text-xs">
                  {PM_RECORD_TYPE_LABELS[resolved.kind]}
                  {resolved.is_one_on_one ? " (1-on-1)" : ""}
                </Badge>
                <Badge variant="secondary" className="text-xs">
                  {resolved.status_label}
                </Badge>
                <span className="text-muted-foreground font-mono text-xs tabular-nums">
                  {formatShortDateRange(resolved.recorded_date, resolved.recorded_date)}
                </span>
              </div>
              <DialogTitle className="text-lg font-semibold">{resolved.title}</DialogTitle>
              <DialogDescription className="text-muted-foreground text-xs">
                Read-only record from your paired Line Manager.
              </DialogDescription>
            </DialogHeader>

            <DialogBody className="space-y-4">
              {detailQuery.isError && (
                <ErrorCard
                  flat
                  title="Could not refresh record details"
                  message="Showing the latest loaded summary. Retry to fetch fresh details."
                  onRetry={() => void detailQuery.refetch()}
                />
              )}

              <dl className="border-border grid gap-3 rounded-lg border p-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-muted-foreground text-xs">Line Manager</dt>
                  <dd className="mt-0.5 font-medium">
                    <Link
                      to={`/pm/line-managers/${resolved.line_manager_id}`}
                      state={origin}
                      className="text-primary hover:underline"
                    >
                      {resolved.line_manager_name}
                    </Link>
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground text-xs">Relevant person</dt>
                  <dd className="text-foreground mt-0.5 font-medium">
                    {canOpenPerson && personMember && personTeamQuery.data ? (
                      <PmEmployeeDrawer
                        member={personMember}
                        today={personTeamQuery.data.business_today}
                      />
                    ) : (
                      resolved.person_name
                    )}
                  </dd>
                </div>
                {resolved.team_name && (
                  <div>
                    <dt className="text-muted-foreground text-xs">Team</dt>
                    <dd className="text-foreground mt-0.5">{resolved.team_name}</dd>
                  </div>
                )}
                {resolved.decision_owner && (
                  <div>
                    <dt className="text-muted-foreground text-xs">Decision owner</dt>
                    <dd className="text-foreground mt-0.5">{resolved.decision_owner}</dd>
                  </div>
                )}
                {metadataEntries.map(([key, value]) => (
                  <div key={key}>
                    <dt className="text-muted-foreground text-xs">{METADATA_LABELS[key]}</dt>
                    <dd className="text-foreground mt-0.5 font-mono text-xs tabular-nums">
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>

              {resolved.pm_note?.trim() && (
                <section aria-label="Note for you" className="space-y-1.5">
                  <h3 className="text-sm font-semibold">Note for you</h3>
                  <p className="border-border bg-muted/40 text-foreground rounded-lg border p-3 text-sm whitespace-pre-wrap">
                    {resolved.pm_note}
                  </p>
                </section>
              )}

              {summaryHeading && (
                <section aria-label={summaryHeading} className="space-y-1.5">
                  <h3 className="text-sm font-semibold">{summaryHeading}</h3>
                  {resolved.shared_summary ? (
                    <div className="border-border bg-muted/40 text-foreground rounded-lg border p-3">
                      <MeetingMinutes
                        meetingId={resolved.record_id}
                        minutes={resolved.minutes}
                        text={resolved.shared_summary}
                        headingLevel={4}
                      />
                    </div>
                  ) : isSquadMeeting ? (
                    <div className="border-border bg-muted/30 text-muted-foreground flex items-center gap-2 rounded-lg border p-3 text-sm">
                      <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>The Line Manager has not shared the squad minutes with you.</span>
                    </div>
                  ) : (
                    <div className="border-border bg-muted/30 text-muted-foreground flex items-center gap-2 rounded-lg border p-3 text-sm">
                      <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Summary restricted or unavailable</span>
                    </div>
                  )}
                </section>
              )}
            </DialogBody>

            <DialogFooter>
              <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
                Close
              </Button>
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

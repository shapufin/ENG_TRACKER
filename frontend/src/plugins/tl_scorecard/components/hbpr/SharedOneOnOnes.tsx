import React, { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { MessagesSquare } from "lucide-react";
import { MeetingMinutes } from "@/components/meetings/MeetingMinutes";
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
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { getErrorStatus } from "@/lib/api";
import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import { tlScorecardService } from "../../services/tlScorecardService";
import { LoadingBlock } from "../LoadingBlock";
import { isForbidden } from "./isForbidden";
import { PageNav } from "./PageNav";

// The API's page size (`PAGE_SIZE` in settings).
const PAGE_SIZE = 50;

interface SharedOneOnOnesProps {
  page: number;
  onPageChange: (page: number) => void;
}

/** The 1:1s Line Managers shared with this HBPR: published minutes only, read-only. */
export const SharedOneOnOnes: React.FC<SharedOneOnOnesProps> = ({ page, onPageChange }) => {
  const [openId, setOpenId] = useState<number | null>(null);
  const shared = useQuery({
    queryKey: ["tl-scorecard", "shared-one-on-ones", page],
    queryFn: async () => (await tlScorecardService.listSharedOneOnOnes(page)).data,
    // The view shows the failure and a retry itself.
    meta: { silentError: true },
    retry: false,
  });

  // Stops can shrink the list below the open page, which the API answers with 404.
  const pastEnd = page > 1 && getErrorStatus(shared.error) === 404;
  useEffect(() => {
    if (pastEnd) onPageChange(1);
  }, [pastEnd, onPageChange]);

  // Looked up in the live rows, so a share stopped meanwhile closes on refetch.
  const open = shared.data?.results.find((row) => row.id === openId);
  const focusAfterRef = useDialogFocus(Boolean(open));

  if (shared.isPending || pastEnd) {
    return <LoadingBlock label="Loading shared 1-on-1s…" />;
  }
  if (shared.isError) {
    return (
      <ErrorCard
        title={
          isForbidden(shared.error)
            ? "Only HR business partners can open this view"
            : "Could not load shared 1-on-1s"
        }
        onRetry={() => void shared.refetch()}
      />
    );
  }

  const { results: rows, count } = shared.data;

  if (rows.length === 0) {
    return (
      <EmptyState
        icon={MessagesSquare}
        size="sm"
        title="No shared 1-on-1s yet"
        description="A 1-on-1 appears here when the Line Manager shares it with you."
      />
    );
  }

  return (
    <div className="space-y-3">
      <ul
        aria-label="Shared 1-on-1s"
        className="border-border bg-card divide-border/50 divide-y rounded-xl border shadow-xs"
      >
        {rows.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="min-w-0">
              <p className="text-foreground text-sm font-medium break-words">{row.employee_name}</p>
              <p className="text-muted-foreground text-xs break-words">
                {formatDateDDMMYYYY(row.occurred_on)} · Line Manager: {row.line_manager_name}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-11 sm:min-h-9"
              aria-label={`View 1-on-1 with ${row.employee_name} on ${formatDateDDMMYYYY(row.occurred_on)}`}
              onClick={(event) => {
                focusAfterRef.current = event.currentTarget;
                setOpenId(row.id);
              }}
            >
              View
            </Button>
          </li>
        ))}
      </ul>
      <PageNav
        page={page}
        pageSize={PAGE_SIZE}
        total={count}
        onPageChange={onPageChange}
        noun="meetings"
      />
      {open && (
        <Dialog open onOpenChange={(next) => !next && setOpenId(null)}>
          <DialogContent
            size="lg"
            onCloseAutoFocus={(event) => {
              const el = focusAfterRef.current;
              if (!el) return;
              event.preventDefault();
              focusAfterRef.current = null;
              el.focus();
            }}
          >
            <DialogHeader>
              <DialogTitle>1-on-1 with {open.employee_name}</DialogTitle>
              <DialogDescription>
                {formatDateDDMMYYYY(open.occurred_on)} · Line Manager: {open.line_manager_name}
              </DialogDescription>
            </DialogHeader>
            <DialogBody>
              <MeetingMinutes meetingId={open.id} minutes={open.minutes} text={open.summary} />
            </DialogBody>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpenId(null)}>
                Close
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
};

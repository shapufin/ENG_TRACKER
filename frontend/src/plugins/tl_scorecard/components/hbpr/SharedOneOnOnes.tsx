import React, { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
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
import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import { tlScorecardService } from "../../services/tlScorecardService";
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
  const pastEnd =
    page > 1 &&
    (shared.error as { response?: { status?: number } } | null)?.response?.status === 404;
  useEffect(() => {
    if (pastEnd) onPageChange(1);
  }, [pastEnd, onPageChange]);

  if (shared.isPending || pastEnd) {
    return (
      <div aria-busy="true" className="bg-muted/40 h-40 animate-pulse rounded-xl border">
        <span className="sr-only">Loading shared 1:1s…</span>
      </div>
    );
  }
  if (shared.isError) {
    return (
      <ErrorCard
        title={
          isForbidden(shared.error)
            ? "Only HR business partners can open this view"
            : "Could not load shared 1:1s"
        }
        onRetry={() => void shared.refetch()}
      />
    );
  }

  const { results: rows, count } = shared.data;
  if (rows.length === 0) {
    return (
      <p className="border-border bg-card text-muted-foreground rounded-xl border px-5 py-10 text-center text-sm">
        A 1:1 appears here when the Line Manager shares it with you.
      </p>
    );
  }
  // Looked up in the live rows, so a share stopped meanwhile closes on refetch.
  const open = rows.find((row) => row.id === openId);

  return (
    <div className="space-y-3">
      <ul
        aria-label="Shared 1:1s"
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
              aria-label={`View 1:1 with ${row.employee_name} on ${formatDateDDMMYYYY(row.occurred_on)}`}
              onClick={() => setOpenId(row.id)}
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
          <DialogContent size="lg">
            <DialogHeader>
              <DialogTitle>1:1 with {open.employee_name}</DialogTitle>
              <DialogDescription>
                {formatDateDDMMYYYY(open.occurred_on)} · Line Manager: {open.line_manager_name}
              </DialogDescription>
            </DialogHeader>
            <DialogBody>
              <p className="text-sm leading-relaxed break-words whitespace-pre-wrap">
                {open.minutes}
              </p>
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

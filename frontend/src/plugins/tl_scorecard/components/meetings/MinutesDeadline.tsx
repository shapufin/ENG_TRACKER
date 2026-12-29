import React from "react";
import { Badge } from "@/components/ui/badge";
import { toneSurfaceClass } from "@/components/ui/tone";
import { currentBusinessDateISO, formatDateDDMMYYYY } from "@/lib/date-format-utils";
import { cn } from "@/lib/utils";
import type { MeetingOverview } from "../../types/meetings";
import { deadlineOf } from "./meetingMeta";

type OverviewRow = MeetingOverview["meetings"][string];

/** Whether squad minutes met the 24 working-day hours, or when they are due. */
export const MinutesDeadline: React.FC<{ row: OverviewRow }> = ({ row }) => {
  if (!row.minutes_due_at) return null;
  const { tone } = deadlineOf(
    {
      minutes_due_at: row.minutes_due_at,
      first_shared_at: row.first_shared_at,
      finalised_at: row.finalised_at,
    },
    new Date()
  );
  const due = currentBusinessDateISO(new Date(row.minutes_due_at));
  const label =
    row.first_shared_at || row.finalised_at || tone === "success"
      ? tone === "success"
        ? "On time"
        : "Late"
      : tone === "danger"
        ? "Overdue"
        : `Due ${formatDateDDMMYYYY(due)}`;
  return (
    <Badge variant="outline" className={cn("whitespace-nowrap", toneSurfaceClass[tone])}>
      {label}
    </Badge>
  );
};

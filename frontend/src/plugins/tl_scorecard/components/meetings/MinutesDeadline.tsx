import React from "react";
import { toneTextClass } from "@/components/ui/tone";
import { currentBusinessDateISO, formatDateDDMMYYYY } from "@/lib/date-format-utils";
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
    <span className={`text-xs font-medium whitespace-nowrap ${toneTextClass[tone]}`}>{label}</span>
  );
};

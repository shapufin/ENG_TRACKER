import React from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, CalendarDays, Plane } from "lucide-react";
import { DashboardSectionShell } from "@/components/dashboard/DashboardSectionShell";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/EmptyState";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { leaveTypeLabel } from "@/lib/export-leave-requests";
import type { LeaveRequest } from "@/types";

interface PersonalDashboardLeavesCardProps {
  upcomingLeaves: LeaveRequest[];
}

export const PersonalDashboardLeavesCard: React.FC<PersonalDashboardLeavesCardProps> = ({
  upcomingLeaves,
}) => (
  <DashboardSectionShell
    title="Upcoming Time Off"
    subtitle="Your next leave, pending requests included"
    controls={
      <Link to="/calendar" className="text-primary text-xs font-semibold hover:underline">
        View Calendar
      </Link>
    }
    bodyClassName="flex flex-col gap-3"
  >
    {upcomingLeaves.length === 0 && (
      <EmptyState icon={CalendarDays} title="No upcoming leave" className="p-6" />
    )}
    {upcomingLeaves.map((leave) => (
      <div
        key={leave.id}
        className="border-border bg-muted/[0.02] flex items-center justify-between rounded-xl border p-4"
      >
        <div className="flex items-center gap-3">
          <div className="bg-primary/10 flex h-10 w-10 items-center justify-center rounded-xl">
            <Plane className="text-primary h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-medium">{leaveTypeLabel(leave)}</p>
            <p className="text-muted-foreground text-xs">
              {leave.start_date} → {leave.end_date}
            </p>
          </div>
        </div>
        <div className="flex flex-col items-end gap-1">
          <p className="text-sm font-semibold tabular-nums">{leave.days_requested}d</p>
          <StatusBadge variant={leave.status} appearance="plain" />
        </div>
      </div>
    ))}
    <Button variant="outline" className="w-full" asChild>
      <Link to="/leave-management">
        Request Time Off <ArrowUpRight className="h-4 w-4" />
      </Link>
    </Button>
  </DashboardSectionShell>
);

import React from "react";
import { Clock, Activity, Plane, Shield } from "lucide-react";
import { StatCard } from "@/components/ui/StatCard";
import { AnimatedNumber } from "@/components/ui/AnimatedNumber";
import type { User } from "@/types";

interface PersonalDashboardStatsProps {
  user: User | null;
  personalOvertimeHours: number;
  personalStandbyHours: number;
  vacationBalanceDays: number;
}

export const PersonalDashboardStats: React.FC<PersonalDashboardStatsProps> = ({
  user,
  personalOvertimeHours,
  personalStandbyHours,
  vacationBalanceDays,
}) => (
  <div className="grid grid-cols-2 gap-3 sm:gap-6 lg:grid-cols-4">
    <StatCard
      label="Overtime Hours"
      value={<AnimatedNumber value={personalOvertimeHours} suffix="h" />}
      icon={Clock}
      glow="primary"
      delay={0}
      footer={
        <>
          <span className="text-muted-foreground font-medium tabular-nums">
            {personalOvertimeHours}h tracked
          </span>
          <span className="text-muted-foreground">This period</span>
        </>
      }
    />
    <StatCard
      label="Standby Hours"
      value={<AnimatedNumber value={personalStandbyHours} suffix="h" />}
      icon={Activity}
      glow="success"
      iconColorClass="text-success"
      delay={0.05}
      footer={
        <>
          <span className="text-muted-foreground font-medium tabular-nums">
            {personalStandbyHours}h tracked
          </span>
          <span className="text-muted-foreground">This period</span>
        </>
      }
    />
    <StatCard
      label="Vacation Days Remaining"
      value={
        <AnimatedNumber
          value={vacationBalanceDays}
          suffix="d"
          decimals={Number.isInteger(vacationBalanceDays) ? 0 : 1}
        />
      }
      icon={Plane}
      glow="warning"
      iconColorClass="text-warning"
      trend="See Calendar for booked days"
      delay={0.1}
      footer={
        <>
          <span className="text-muted-foreground font-medium tabular-nums">
            {vacationBalanceDays}d left
          </span>
          <span className="text-muted-foreground">See Calendar</span>
        </>
      }
    />
    <StatCard
      label="System Status"
      value={
        <span className="block text-base wrap-anywhere" title={user?.username || "Active"}>
          {user?.username || "Active"}
        </span>
      }
      icon={Shield}
      glow="destructive"
      iconColorClass="text-destructive"
      delay={0.15}
      statusDotLabel="System active"
    />
  </div>
);

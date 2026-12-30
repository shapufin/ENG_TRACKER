import React from "react";
import { Network } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { usePermissions } from "@/context/PermissionContext";

/**
 * Team-context pill for the AppShell desktop strip (mockup top-bar team
 * chip). Renders only for team leaders with a team. Shows the team name +
 * code from the auth profile — no member count (TeamSummary carries no
 * count; inventing one is forbidden).
 */
export const TeamContextPill: React.FC = () => {
  const { user } = useAuth();
  const { isTeamLeader } = usePermissions();
  const team = user?.teams?.[0];

  if (!isTeamLeader || !team) {
    return null;
  }

  return (
    <div
      aria-label="Team context"
      className="border-border bg-muted flex min-w-0 items-center gap-2 rounded-lg border px-3 py-1.5 text-[13px]"
    >
      <Network className="text-primary h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="text-foreground truncate font-semibold">{team.name}</span>
      {team.code && <span className="text-muted-foreground shrink-0 text-xs">{team.code}</span>}
    </div>
  );
};

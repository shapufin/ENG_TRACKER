import { useQuery } from "@tanstack/react-query";
import { useLocation } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { computePermissions } from "@/context/computePermissions";
import { userService } from "@/services/userService";

const displayName = (person: { first_name: string; last_name: string; username: string }) =>
  `${person.first_name} ${person.last_name}`.trim() || person.username;

/**
 * Name and assigned clients of a member a leader is looking at.
 *
 * A leader cannot read `/users/users/<id>/` for a member (it answers 404), so
 * the squad list the leader is already allowed to see is the source; an admin
 * reads the user directly. `clientIds` is `undefined` until the squad has
 * loaded (and always for an admin, who is not limited to a member's clients).
 */
export const useMemberIdentity = (memberId: number | undefined) => {
  const { user } = useAuth();
  const { isProjectManager, isTeamLeader, isHR } = computePermissions(user);
  const isAdmin = Boolean(user?.is_staff || user?.is_superuser);
  // A Project Manager has no squad to ask for (403); the page they came from passes the name.
  const isPmOnly = isProjectManager && !isTeamLeader && !isHR;
  const passedName = (useLocation().state as { memberName?: string } | null)?.memberName;

  const { data: squad } = useQuery({
    queryKey: ["ticket_kpi", "squad_profiles"],
    queryFn: () => userService.getMyTeamMembers({ excludeManagers: true }),
    enabled: Boolean(memberId) && !isAdmin && !isPmOnly,
  });
  const { data: detail } = useQuery({
    queryKey: ["users", "detail", memberId],
    queryFn: () => userService.getUser(memberId!),
    enabled: Boolean(memberId) && isAdmin,
  });

  const profile = squad?.find((p) => p.user.id === memberId);
  const person = profile?.user ?? detail;
  return {
    name: person ? displayName(person) : memberId ? passedName : undefined,
    clientIds: profile?.clients,
    squadLoaded: squad !== undefined,
    isAdmin,
    squadMembers: squad?.map(({ user: member }) => ({ id: member.id, name: displayName(member) })),
  };
};

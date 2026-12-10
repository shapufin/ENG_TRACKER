import { useQuery } from "@tanstack/react-query";
import { userService } from "@/services/userService";

export function useScorecardDirectReports() {
  return useQuery({
    queryKey: ["team", "members", "scoreable"],
    queryFn: () => userService.getMyTeamMembers({ excludeLeaders: true }),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
}

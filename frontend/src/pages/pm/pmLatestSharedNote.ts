import { pmScorecardService } from "@/services/pmScorecardService";

export function loadLatestSharedNote(managerId: number, type: "meeting" | "pip") {
  return pmScorecardService.getLatestNote(managerId, type);
}

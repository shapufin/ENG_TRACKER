import { useEffect, useState } from "react";
import { tlScorecardService } from "../services/tlScorecardService";
import type { SelectOption } from "./MemberSelectField";

export const loadTeamMemberOptions = async (): Promise<SelectOption[]> =>
  (await tlScorecardService.getTeamMembers()).data.map(({ id, full_name, username }) => ({
    id,
    label: full_name || username,
  }));

/**
 * Whom the API accepts as the subject of a record or 1-on-1 of this leader (active, no leader, no
 * Project Manager), as Select options, loaded once `open` is true.
 * A failed load surfaces `loadError` — the old raw <select> silently rendered
 * an empty list, so a TL could not tell "no members" from "load failed".
 */
export const useTeamMemberOptions = (open: boolean, enabled = true) => {
  const [options, setOptions] = useState<SelectOption[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !enabled) return;
    let cancelled = false;
    loadTeamMemberOptions()
      .then((loaded) => {
        if (cancelled) return;
        setOptions(loaded);
        setLoadError(null);
      })
      .catch(() => {
        if (!cancelled) {
          setLoadError("Could not load your team members. Close this dialog and try again.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, enabled]);

  return { options, loadError };
};

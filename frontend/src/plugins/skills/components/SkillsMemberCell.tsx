import React from "react";
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";
import type { TeamMatrixRow } from "../types/skills";

/** Gradient chip pairs (mockup member avatars) — slate/zinc excluded (D2). */
const GRADIENTS = [
  "from-amber-500 to-rose-600",
  "from-blue-500 to-indigo-600",
  "from-emerald-500 to-teal-600",
  "from-violet-500 to-fuchsia-600",
  "from-cyan-500 to-blue-600",
  "from-orange-500 to-amber-600",
  "from-rose-500 to-red-600",
  "from-lime-500 to-emerald-600",
] as const;

const initialsOf = (name: string): string => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0].charAt(0);
  const second = parts.length > 1 ? parts[parts.length - 1].charAt(0) : "";
  return `${first}${second}`.toUpperCase();
};

const NAME_LINK = "focus-visible:outline-ring rounded-xs hover:underline focus-visible:outline-2";

interface SkillsMemberCellProps {
  row: TeamMatrixRow;
  /** Compact: single line (avatar + name) for h-7 virtualized grid rows. */
  compact?: boolean;
  className?: string;
  /** False where the cell sits inside another control, which cannot hold a link. */
  linked?: boolean;
}

export const SkillsMemberCell: React.FC<SkillsMemberCellProps> = ({
  row,
  compact = false,
  className,
  linked = true,
}) => {
  const Name = linked ? Link : "span";
  const displayName = row.full_name?.trim() || row.username;
  const gradient = GRADIENTS[row.user_id % GRADIENTS.length];
  const readiness = linked
    ? {
        to: `/skills/history?user_id=${row.user_id}`,
        "aria-label": `Readiness for ${displayName}`,
      }
    : {};
  return (
    <div className={cn("flex min-w-0 items-center gap-2", className)}>
      <span
        aria-hidden="true"
        className={cn(
          "flex shrink-0 items-center justify-center bg-linear-to-br font-bold text-white uppercase shadow-sm ring-1 ring-white/10",
          compact ? "h-6 w-6 rounded-md text-xs" : "h-7 w-7 rounded-lg text-xs",
          gradient
        )}
      >
        {initialsOf(displayName)}
      </span>
      {compact ? (
        <Name
          {...(readiness as { to: string })}
          className={cn(NAME_LINK, "truncate text-xs font-medium")}
          title={`${displayName} (@${row.username})`}
        >
          {displayName}
        </Name>
      ) : (
        <span className="min-w-0">
          <Name
            {...(readiness as { to: string })}
            className={cn(NAME_LINK, "block truncate text-sm leading-tight font-medium")}
            title={displayName}
          >
            {displayName}
          </Name>
          {displayName !== row.username && (
            <span
              className="text-muted-foreground block truncate text-xs leading-tight"
              title={row.username}
            >
              @{row.username}
            </span>
          )}
        </span>
      )}
    </div>
  );
};

import { InitialsAvatar } from "@/components/ui/avatar";
import React from "react";

interface UserCellProps {
  name?: string | null;
  /** Tech + held level labels, e.g. ["Infrastructure L3"]. Rendered under the
   * name so approvers can see the submitter's grade without leaving the queue. */
  techLevels?: string[];
  /** Second line under the name, e.g. the email address. */
  subtitle?: string | null;
}

export const UserCell: React.FC<UserCellProps> = ({ name, techLevels, subtitle }) => {
  return (
    <div className="flex items-center gap-2">
      <InitialsAvatar name={name} size="md" />
      <div className="min-w-0">
        <span
          className="block truncate font-semibold max-md:break-words max-md:whitespace-normal"
          title={name ?? "Unknown"}
        >
          {name || "Unknown"}
        </span>
        {subtitle && (
          <span
            className="text-muted-foreground block truncate text-xs max-md:break-all max-md:whitespace-normal"
            title={subtitle}
          >
            {subtitle}
          </span>
        )}
        {(techLevels?.length ?? 0) > 0 && (
          <span
            className="text-muted-foreground block truncate text-xs max-md:break-all max-md:whitespace-normal"
            title={techLevels!.join(" · ")}
          >
            {techLevels!.join(" · ")}
          </span>
        )}
      </div>
    </div>
  );
};

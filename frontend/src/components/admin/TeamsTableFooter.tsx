import React from "react";

interface TeamsTableFooterProps {
  count: number;
}

export const TeamsTableFooter: React.FC<TeamsTableFooterProps> = ({ count }) => (
  <div className="border-border/50 text-muted-foreground border-t px-3 py-3 text-sm">
    {count} result{count !== 1 ? "s" : ""}
  </div>
);

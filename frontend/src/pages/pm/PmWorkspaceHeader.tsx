import React from "react";
import { Link } from "react-router-dom";
import { CalendarDays, Users } from "lucide-react";
import { cn } from "@/lib/utils";

interface PmWorkspaceHeaderProps {
  activeView: "line-managers" | "team-availability";
  title: string;
  subtitle: string;
}

export const PmWorkspaceHeader: React.FC<PmWorkspaceHeaderProps> = ({
  activeView,
  title,
  subtitle,
}) => {
  return (
    <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-foreground text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="text-muted-foreground mt-0.5 text-sm">{subtitle}</p>
      </div>
      <nav
        aria-label="Management views"
        className="border-border bg-card inline-flex shrink-0 self-start rounded-lg border p-1 sm:self-auto"
      >
        <Link
          to="/pm/line-managers"
          aria-current={activeView === "line-managers" ? "page" : undefined}
          className={cn(
            "focus-visible:ring-primary/40 inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:outline-none",
            activeView === "line-managers"
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:bg-accent hover:text-foreground"
          )}
        >
          <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
          Line Managers
        </Link>
        <Link
          to="/pm/team-availability"
          aria-current={activeView === "team-availability" ? "page" : undefined}
          className={cn(
            "focus-visible:ring-primary/40 inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:outline-none",
            activeView === "team-availability"
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:bg-accent hover:text-foreground"
          )}
        >
          <CalendarDays className="h-4 w-4 shrink-0" aria-hidden="true" />
          Team availability
        </Link>
      </nav>
    </header>
  );
};

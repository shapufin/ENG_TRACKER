import React from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ArrowUpRight, CalendarDays, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { pmMetricsService } from "@/services/pmMetricsService";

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
  const sla = useQuery({
    queryKey: ["pm", "sla"],
    queryFn: pmMetricsService.getSla,
    // Optional here: without it the link simply shows no figure.
    meta: { silentError: true },
  });
  const onTime = sla.data?.own_decisions?.on_time_pct;
  return (
    <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-foreground text-page-title font-bold tracking-tight">{title}</h1>
        <p className="text-muted-foreground mt-0.5 text-xs">{subtitle}</p>
      </div>
      <div className="flex max-w-full min-w-0 flex-wrap items-center gap-2 sm:flex-nowrap">
        <Link
          to="/pm/scorecard"
          className="border-border bg-card text-primary hover:bg-accent focus-visible:ring-primary/40 inline-flex min-h-9 max-w-full min-w-0 flex-wrap items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none sm:shrink-0 sm:flex-nowrap sm:whitespace-nowrap"
        >
          Open scorecard
          {onTime != null && (
            <span
              className="text-muted-foreground font-mono text-xs tabular-nums"
              title="Your leave decisions made on time in the last 30 days"
            >
              · {onTime}% on time
            </span>
          )}
          <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        </Link>
        <nav
          aria-label="Management views"
          className="border-border bg-card inline-flex max-w-full flex-wrap self-start rounded-lg border p-1 sm:shrink-0 sm:flex-nowrap sm:self-auto"
        >
          <Link
            to="/pm/line-managers"
            aria-current={activeView === "line-managers" ? "page" : undefined}
            className={cn(
              "focus-visible:ring-ring inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:outline-none",
              activeView === "line-managers"
                ? "bg-foreground text-background"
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
              "focus-visible:ring-ring inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:outline-none",
              activeView === "team-availability"
                ? "bg-foreground text-background"
                : "text-muted-foreground hover:bg-accent hover:text-foreground"
            )}
          >
            <CalendarDays className="h-4 w-4 shrink-0" aria-hidden="true" />
            Team availability
          </Link>
        </nav>
      </div>
    </header>
  );
};

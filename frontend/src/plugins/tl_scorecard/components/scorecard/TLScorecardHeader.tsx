import React, { useState } from "react";
import { Link } from "react-router-dom";
import { ScrollFadeX } from "@/components/ui/ScrollFadeX";
import { useQuery } from "@tanstack/react-query";
import {
  CircleHelp,
  FolderArchive,
  LayoutDashboard,
  LineChart,
  ListChecks,
  Users,
} from "lucide-react";
import { PageShell } from "@/components/layout/PageShell";
import { UserAvatar } from "@/components/calendar/UserAvatar";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toneSurfaceClass } from "@/components/ui/tone";
import { LAYOUT_ID } from "@/lib/motion";
import { userService } from "@/services/userService";
import { ExportButton } from "../ExportButton";
import { ReportingMonthSelect } from "./ReportingMonthSelect";
import { ReportingYearSelect } from "./ReportingYearSelect";
import { ScorecardGuideDialog } from "./ScorecardGuideDialog";
import type { ScorecardTargets } from "../../types/tlScorecard";

export type TLScorecardTab = "overview" | "team" | "records" | "evidence";

/** Current calendar quarter, e.g. "Q4 Active" — the program runs every quarter. */
const quarterLabel = (): string => `Q${Math.floor(new Date().getMonth() / 3) + 1} Active`;

const MAX_VISIBLE_AVATARS = 4;

const TABS = [
  { value: "overview", label: "Overview", icon: LayoutDashboard },
  { value: "team", label: "Team", icon: Users },
  { value: "records", label: "Records", icon: ListChecks },
  { value: "evidence", label: "Partnership log", icon: FolderArchive },
] as const;

/** Pill trigger: 44px touch target, active pill lifts onto the card surface. */
const TAB_TRIGGER_CLASS =
  "min-h-11 rounded-full px-4 data-[state=active]:bg-card data-[state=active]:shadow-xs";

/**
 * Overlapping direct-report avatar stack for the header meta line. Decorative:
 * renders nothing while loading, on error, or when the team is empty, so the
 * layout never shifts. Lists only people the leader can score (no Managers or Line Managers),
 * so it has its own key under ["team", "members"].
 */
const DirectReportStack: React.FC = () => {
  const { data: members } = useQuery({
    queryKey: ["team", "members", "scoreable"],
    queryFn: () => userService.getMyTeamMembers({ excludeLeaders: true }),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
  if (!members || members.length === 0) return null;
  const visible = members.slice(0, MAX_VISIBLE_AVATARS);
  const overflow = members.length - visible.length;
  return (
    <span className="inline-flex items-center gap-2">
      <span aria-hidden="true" className="text-border max-sm:hidden">
        •
      </span>
      <span role="group" aria-label="Direct reports" className="inline-flex items-center">
        {visible.map((m) => (
          <UserAvatar
            key={m.user.id}
            name={m.user.full_name || undefined}
            email={m.user.username}
            colorSeed={m.user.id}
            size="xs"
            className="ring-card -ml-1 ring-2 first:ml-0"
          />
        ))}
        {overflow > 0 && (
          <span
            aria-label={`${overflow} more team members`}
            className="bg-muted text-muted-foreground ring-card -ml-1 inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold ring-2"
          >
            +{overflow}
          </span>
        )}
      </span>
    </span>
  );
};

interface TLScorecardHeaderProps {
  subtitle?: string;
  tab: TLScorecardTab;
  onTabChange: (tab: TLScorecardTab) => void;
  /** ISO date inside the exported month; defaults to the current month. */
  month?: string;
  year?: number;
  onMonthChange?: (month: string) => void;
  onYearChange?: (year: number) => void;
  targets?: ScorecardTargets;
  children: React.ReactNode;
}

/** Shell for the Line Manager's authoring workspace: title, sections and tabs. */
export const TLScorecardHeader: React.FC<TLScorecardHeaderProps> = ({
  subtitle,
  tab,
  onTabChange,
  month,
  year,
  onMonthChange,
  onYearChange,
  targets,
  children,
}) => {
  const [guideOpen, setGuideOpen] = useState(false);

  return (
    <PageShell
      title="TL Scorecard"
      subtitle={
        subtitle ? (
          <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>{subtitle}</span>
            <DirectReportStack />
          </span>
        ) : undefined
      }
      titleBadge={
        <span
          role="status"
          aria-label={quarterLabel()}
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${toneSurfaceClass.success}`}
        >
          <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
          {quarterLabel()}
        </span>
      }
      actions={
        // Wraps below xl: with the sidebar open, a tablet has too little room for one line.
        // The guide button is its own item so Export + Visualize stay an inseparable pair.
        <div className="flex flex-wrap items-center gap-2 xl:flex-nowrap">
          {year != null && onYearChange && month != null && onMonthChange && (
            <div className="flex items-center gap-1.5 sm:gap-2">
              <ReportingMonthSelect year={year} month={month} onMonthChange={onMonthChange} />
              <ReportingYearSelect year={year} onYearChange={onYearChange} />
            </div>
          )}
          {targets && (
            <Button
              type="button"
              variant="outline"
              size="control-icon-sm"
              aria-label="How the scorecard is measured"
              title="How the scorecard is measured"
              onClick={() => setGuideOpen(true)}
            >
              <CircleHelp className="h-4 w-4" aria-hidden="true" />
            </Button>
          )}
          <div className="flex items-center gap-2">
            <ExportButton month={month} />
            <Button size="sm" asChild>
              <Link to="/tl-scorecard/visualize">
                <LineChart className="mr-2 h-4 w-4" aria-hidden="true" />
                Visualize
              </Link>
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-6">
        <ScrollFadeX className="-mx-1 px-1 py-1">
          <Tabs
            value={tab}
            layoutId={LAYOUT_ID.tlScorecardTabs}
            onValueChange={(value) => onTabChange(value as TLScorecardTab)}
          >
            <TabsList aria-label="Scorecard sections" className="h-auto gap-1 rounded-full p-1">
              {TABS.map(({ value, label, icon: Icon }) => (
                <TabsTrigger
                  key={value}
                  value={value}
                  density="compact"
                  className={TAB_TRIGGER_CLASS}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  {label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </ScrollFadeX>
        {children}
      </div>
      {targets && (
        <ScorecardGuideDialog open={guideOpen} onOpenChange={setGuideOpen} targets={targets} />
      )}
    </PageShell>
  );
};

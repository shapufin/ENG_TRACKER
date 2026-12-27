import React, { Suspense, lazy, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import {
  BarChart3,
  CircleHelp,
  FolderKanban,
  LayoutGrid,
  ListChecks,
  Lock,
  MessagesSquare,
  Users,
} from "lucide-react";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const LazyVisualizationReport = lazy(() =>
  import("../../pages/TLScorecardVisualizationPage").then((m) => ({
    default: m.VisualizationReport,
  }))
);
import { UserAvatar } from "@/components/calendar/UserAvatar";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toneSurfaceClass } from "@/components/ui/tone";
import { DURATION, EASE, LAYOUT_ID, useMotionTransition } from "@/lib/motion";
import { formatMonthLabel } from "@/lib/monthOptions";
import { cn } from "@/lib/utils";
import { userService } from "@/services/userService";
import type { ScorecardTargets } from "../../types/tlScorecard";
import { ExportButton } from "../ExportButton";
import { ReportingMonthSelect } from "./ReportingMonthSelect";
import { ReportingYearSelect } from "./ReportingYearSelect";
import { ScorecardGuideDialog } from "./ScorecardGuideDialog";

export type TLScorecardTab = "overview" | "team" | "meetings" | "records" | "evidence";

const MAX_VISIBLE_AVATARS = 4;

const TABS: Array<{
  value: TLScorecardTab;
  label: string;
  icon: typeof LayoutGrid;
}> = [
  { value: "overview", label: "Overview", icon: LayoutGrid },
  { value: "team", label: "Team", icon: Users },
  { value: "meetings", label: "Meetings", icon: MessagesSquare },
  { value: "records", label: "Records", icon: ListChecks },
  { value: "evidence", label: "Squad Meeting", icon: FolderKanban },
];

/**
 * Overlapping direct-report avatar stack for the header meta line. Decorative:
 * renders nothing while loading, on error, or when the team is empty, so the
 * layout never shifts. Lists only people the leader can score (no Managers or Line Managers).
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
  /** ISO date inside the exported month; omitted on Squad Meeting. */
  month?: string;
  year?: number;
  onMonthChange?: (month: string) => void;
  onYearChange?: (year: number) => void;
  frozen?: boolean;
  teamSize?: number;
  totalRecords?: number;
  /** False for a viewer who holds no squad meetings. */
  showSquad?: boolean;
  targets?: ScorecardTargets;
  children: React.ReactNode;
}

/** Crisp full-bleed executive header shell + underline tab bar for the TL Scorecard. */
export const TLScorecardHeader: React.FC<TLScorecardHeaderProps> = ({
  subtitle,
  tab,
  onTabChange,
  month,
  year,
  onMonthChange,
  onYearChange,
  frozen,
  teamSize,
  totalRecords,
  showSquad = true,
  targets,
  children,
}) => {
  const [guideOpen, setGuideOpen] = useState(false);
  const { pathname, search, state } = useLocation();
  const navigate = useNavigate();
  const visualizeTrigger = useRef<HTMLAnchorElement>(null);
  const visualizing =
    pathname === "/tl-scorecard/visualize" && state?.backgroundPathname === "/tl-scorecard";
  const underlineTransition = useMotionTransition({
    duration: DURATION.base,
    ease: EASE.standard,
  });

  const countFor = (value: TLScorecardTab): number | undefined => {
    if (value === "team") return teamSize;
    if (value === "records") return totalRecords;
    return undefined;
  };

  return (
    <div className="min-h-full">
      <header className="border-line-subtle bg-card border-b shadow-[var(--shadow-card)]">
        <div
          // ds-allow-hardcode: TL Scorecard page width, as in the existing layout
          className="mx-auto max-w-[1360px] px-4 pt-3.5 sm:px-6 lg:px-8"
        >
          <div className="flex flex-col gap-3 pb-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-foreground text-xl font-bold tracking-tight sm:text-[22px]">
                  TL Scorecard
                </h1>
                {month && (
                  <span className="text-muted-foreground text-xs font-semibold whitespace-nowrap tabular-nums">
                    {formatMonthLabel(month)}
                  </span>
                )}
                {frozen && (
                  <span
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium",
                      toneSurfaceClass.warning
                    )}
                  >
                    <Lock className="h-3 w-3" aria-hidden="true" />
                    Frozen
                  </span>
                )}
              </div>
              {subtitle && (
                <div className="text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                  <span className="min-w-0">{subtitle}</span>
                  <DirectReportStack />
                </div>
              )}
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-1.5 xl:flex-nowrap">
              {year != null && onYearChange && (
                <div className="border-line-subtle bg-muted/50 flex items-center gap-1 rounded-lg border p-0.5">
                  {month != null && onMonthChange && (
                    <ReportingMonthSelect year={year} month={month} onMonthChange={onMonthChange} />
                  )}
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

              <div className="flex items-center gap-1.5">
                <ExportButton month={month} />
                {/* On the Meetings tab "Start meeting" leads. */}
                <Button
                  size="control-sm"
                  variant={tab === "meetings" ? "outline" : "default"}
                  asChild
                >
                  <Link
                    ref={visualizeTrigger}
                    to={{ pathname: "/tl-scorecard/visualize", search }}
                    state={{ backgroundPathname: "/tl-scorecard" }}
                    aria-haspopup="dialog"
                    className="no-underline hover:no-underline focus:no-underline"
                  >
                    <BarChart3 className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                    Visualize
                  </Link>
                </Button>
              </div>
            </div>
          </div>

          <Tabs value={tab} onValueChange={(value) => onTabChange(value as TLScorecardTab)}>
            <TabsList
              // ds-allow-hardcode: no Tailwind utility hides the tab strip scrollbar
              className="border-line-subtle -mb-px flex h-auto w-full [scrollbar-width:none] justify-start gap-1.5 overflow-x-auto rounded-none border-t bg-transparent p-0 shadow-none"
              aria-label="TL Scorecard sections"
            >
              {TABS.filter((item) => showSquad || item.value !== "evidence").map(
                ({ value, label, icon: Icon }) => {
                  const isActive = tab === value;
                  const count = countFor(value);
                  return (
                    <TabsTrigger
                      key={value}
                      value={value}
                      className={cn(
                        "relative h-auto shrink-0 gap-1.5 rounded-none border-0 bg-transparent px-3 py-2.5 text-xs font-semibold shadow-none transition-colors",
                        "data-[state=active]:text-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none",
                        "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      <Icon
                        className={cn(
                          "h-3.5 w-3.5 shrink-0",
                          isActive ? "text-primary" : "text-muted-foreground"
                        )}
                        aria-hidden="true"
                      />
                      <span>{label}</span>
                      {count !== undefined && (
                        <span
                          className={cn(
                            "text-xs tabular-nums",
                            isActive ? "text-primary" : "text-muted-foreground"
                          )}
                        >
                          {count}
                        </span>
                      )}
                      {isActive && (
                        <motion.span
                          layoutId={LAYOUT_ID.tlScorecardTabs}
                          transition={underlineTransition}
                          className="bg-primary absolute inset-x-0 bottom-0 h-[2.5px] rounded-t-full"
                        />
                      )}
                    </TabsTrigger>
                  );
                }
              )}
            </TabsList>
          </Tabs>
        </div>
      </header>
      {/* ds-allow-hardcode: TL Scorecard page width, as in the existing layout */}
      <div className="mx-auto max-w-[1360px] px-4 pt-5 pb-8 sm:px-6 lg:px-8">{children}</div>
      {targets && (
        <ScorecardGuideDialog open={guideOpen} onOpenChange={setGuideOpen} targets={targets} />
      )}
      <Dialog
        open={visualizing}
        onOpenChange={(open) => {
          if (!open) {
            if (window.history.length > 1) navigate(-1);
            else navigate({ pathname: "/tl-scorecard", search }, { replace: true });
          }
        }}
      >
        <DialogContent
          size="xl"
          className="min-w-0 rounded-xl sm:w-[700px] sm:rounded-xl"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            visualizeTrigger.current?.focus();
          }}
        >
          <DialogHeader className="pr-12">
            <DialogTitle>TL Scorecard Visualization</DialogTitle>
          </DialogHeader>
          <DialogBody className="min-w-0">
            {visualizing && (
              <Suspense
                fallback={
                  <div className="text-muted-foreground py-8 text-center text-sm">
                    Loading visualization…
                  </div>
                }
              >
                <LazyVisualizationReport />
              </Suspense>
            )}
          </DialogBody>
        </DialogContent>
      </Dialog>
    </div>
  );
};

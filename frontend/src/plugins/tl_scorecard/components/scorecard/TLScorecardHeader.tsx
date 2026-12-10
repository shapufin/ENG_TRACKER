import React, { Suspense, lazy, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  CircleHelp,
  FolderArchive,
  LayoutDashboard,
  LineChart,
  ListChecks,
  Users,
} from "lucide-react";
import { currentBusinessMonthKey, currentBusinessYear } from "@/lib/date-format-utils";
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
import { SCORECARD_PATH, VISUALIZE_PATH } from "../../lib/reportingPeriod";
import { UserAvatar } from "@/components/calendar/UserAvatar";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toneSurfaceClass } from "@/components/ui/tone";
import { useScorecardDirectReports } from "../../hooks/useScorecardDirectReports";
import { ExportButton } from "../ExportButton";
import { ReportingMonthSelect } from "./ReportingMonthSelect";
import { ReportingYearSelect } from "./ReportingYearSelect";
import { ScorecardGuideDialog } from "./ScorecardGuideDialog";
import type { ScorecardTargets } from "../../types/tlScorecard";

export type TLScorecardTab = "overview" | "team" | "records" | "evidence";

const MAX_VISIBLE_AVATARS = 4;

const TABS = [
  { value: "overview", label: "Overview", icon: LayoutDashboard },
  { value: "team", label: "Team", icon: Users },
  { value: "records", label: "Records", icon: ListChecks },
  { value: "evidence", label: "Partnership log", icon: FolderArchive },
] as const;

/**
 * Overlapping direct-report avatar stack for the header meta line. Decorative:
 * renders nothing while loading, on error, or when the team is empty, so the
 * layout never shifts. Lists only people the leader can score (no Managers or Line Managers),
 * so it has its own key under ["team", "members"].
 */
const DirectReportStack: React.FC = () => {
  const { data: members } = useScorecardDirectReports();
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
  month = currentBusinessMonthKey() + "-01",
  year,
  onMonthChange,
  onYearChange,
  targets,
  children,
}) => {
  const [guideOpen, setGuideOpen] = useState(false);
  const { pathname, search, state } = useLocation();
  const navigate = useNavigate();
  const visualizeTrigger = useRef<HTMLAnchorElement>(null);
  const visualizing = pathname === VISUALIZE_PATH && state?.backgroundPathname === SCORECARD_PATH;
  const activeYear = year ?? Number(month.slice(0, 4));
  const quarterNum = Math.ceil(Number(month.slice(5, 7)) / 3);
  const quarter =
    activeYear === currentBusinessYear() ? `Q${quarterNum} Active` : `Q${quarterNum} ${activeYear}`;

  return (
    <div className="mx-auto w-full max-w-[1296px] min-w-0">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight">TL Scorecard</h1>
            <span
              className={
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold " +
                toneSurfaceClass.success
              }
            >
              <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
              {quarter}
            </span>
          </div>
          {subtitle && (
            <div className="text-muted-foreground mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              <span>{subtitle}</span>
              <DirectReportStack />
            </div>
          )}
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {year != null && onYearChange && onMonthChange && (
            <div className="flex flex-wrap items-center gap-2">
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
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <ExportButton month={month} />
            <Button size="sm" asChild>
              <Link
                ref={visualizeTrigger}
                to={{ pathname: VISUALIZE_PATH, search }}
                state={{ backgroundPathname: SCORECARD_PATH }}
                aria-haspopup="dialog"
              >
                <LineChart className="mr-2 h-4 w-4" aria-hidden="true" />
                Visualize
              </Link>
            </Button>
          </div>
        </div>
      </header>
      <Tabs value={tab} onValueChange={(value) => onTabChange(value as TLScorecardTab)}>
        <TabsList
          aria-label="Scorecard sections"
          className="border-border flex h-auto flex-wrap justify-start gap-x-2 gap-y-1 rounded-none border-b bg-transparent p-0"
        >
          {TABS.map(({ value, label, icon: Icon }) => (
            <TabsTrigger
              key={value}
              value={value}
              className="data-[state=active]:border-primary min-h-11 gap-1.5 rounded-none border-b-2 border-transparent px-2 data-[state=active]:bg-transparent data-[state=active]:shadow-none sm:px-3"
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value={tab} className="mt-5 min-w-0 space-y-5">
          {children}
        </TabsContent>
      </Tabs>
      {targets && (
        <ScorecardGuideDialog open={guideOpen} onOpenChange={setGuideOpen} targets={targets} />
      )}
      <Dialog
        open={visualizing}
        onOpenChange={(open) => {
          if (!open) {
            if (window.history.length > 1) navigate(-1);
            else navigate({ pathname: SCORECARD_PATH, search }, { replace: true });
          }
        }}
      >
        <DialogContent
          size="xl"
          className="h-[478px] min-w-0 rounded-xl sm:w-[700px] sm:rounded-xl"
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
                <LazyVisualizationReport month={month} />
              </Suspense>
            )}
          </DialogBody>
        </DialogContent>
      </Dialog>
    </div>
  );
};

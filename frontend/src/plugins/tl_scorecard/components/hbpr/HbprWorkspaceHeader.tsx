import React from "react";
import { reportingYearOptions } from "../scorecard/reportingYearOptions";
import { ScrollFadeX } from "@/components/ui/ScrollFadeX";
import { PageShell } from "@/components/layout/PageShell";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toneSurfaceClass, type Tone } from "@/components/ui/tone";
import { LAYOUT_ID } from "@/lib/motion";
import type { HbprNeedsAttention } from "../../types/tlScorecard";
import { ExportButton } from "../ExportButton";

export type HbprView = "overview" | "leaders" | "records" | "shared" | "evidence";

const VIEWS: { value: HbprView; label: string }[] = [
  { value: "overview", label: "Overview" },
  { value: "leaders", label: "Line Managers" },
  { value: "records", label: "Records" },
  { value: "shared", label: "Shared 1-on-1s" },
  { value: "evidence", label: "Partnership log" },
];

interface HbprWorkspaceHeaderProps {
  view: HbprView;
  onViewChange: (view: HbprView) => void;
  year: number;
  onYearChange: (year: number) => void;
  exportLeaderId?: number;
  exportLeaderName?: string;
  /** Null while loading or when the workspace is empty: no pill. */
  attention?: HbprNeedsAttention | null;
  children: React.ReactNode;
}

/** Header pill from real attention counts: overdue first, then due, else all clear. */
const statusForAttention = (
  attention: HbprNeedsAttention | null | undefined
): { label: string; tone: Tone } | null => {
  if (!attention) return null;
  if (attention.cadence_overdue > 0)
    return {
      label: `${attention.cadence_overdue} overdue`,
      tone: "danger",
    };
  if (attention.cadence_due > 0) return { label: `${attention.cadence_due} due`, tone: "warning" };
  if (attention.cadence_missing > 0)
    return { label: `${attention.cadence_missing} cadence not set`, tone: "warning" };
  return { label: "Cadence on track", tone: "success" };
};

/**
 * Keeps the active tab visible inside the scrollable tab row on narrow screens
 * (the row hides its scrollbar, so an off-screen tab would be undiscoverable).
 */
const useActiveTabVisible = (view: HbprView) => {
  const listRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const active = listRef.current?.querySelector('[data-state="active"]');
    // scrollIntoView is a no-op in JSDOM — the optional call keeps tests green.
    active?.scrollIntoView?.({
      inline: "center",
      block: "nearest",
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  }, [view]);
  return listRef;
};

/** Workspace shell: title, reporting-period selector, evidence export and views. */
export const HbprWorkspaceHeader: React.FC<HbprWorkspaceHeaderProps> = ({
  view,
  onViewChange,
  year,
  onYearChange,
  exportLeaderId,
  exportLeaderName,
  attention,
  children,
}: HbprWorkspaceHeaderProps) => {
  const status = statusForAttention(attention);
  const listRef = useActiveTabVisible(view);
  return (
    <PageShell
      title="HBPR Workspace"
      subtitle="Governance partnership with the Line Managers assigned to you"
      titleBadge={
        status && (
          <span
            role="status"
            aria-label={status.label}
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${toneSurfaceClass[status.tone]}`}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
            {status.label}
          </span>
        )
      }
      actions={
        <>
          <div>
            <Label htmlFor="hbpr-reporting-year" className="text-xs">
              Reporting period
            </Label>
            <Select value={String(year)} onValueChange={(v) => onYearChange(Number(v))}>
              <SelectTrigger id="hbpr-reporting-year" className="mt-1 w-36">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {reportingYearOptions(year).map((option) => (
                  <SelectItem key={option} value={String(option)}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {exportLeaderId !== undefined && (
            <div>
              <span className="text-muted-foreground block text-xs">
                Export{exportLeaderName ? ` · ${exportLeaderName}` : ""}
              </span>
              <ExportButton leaderId={exportLeaderId} year={year} />
            </div>
          )}
        </>
      }
    >
      <Tabs
        value={view}
        layoutId={LAYOUT_ID.hbprWorkspaceTabs}
        onValueChange={(value) => onViewChange(value as HbprView)}
        className="space-y-6"
      >
        <ScrollFadeX className="max-w-full min-w-0">
          <TabsList ref={listRef} aria-label="HBPR workspace sections">
            {VIEWS.map((v) => (
              <TabsTrigger
                key={v.value}
                value={v.value}
                density="compact"
                className="data-[state=active]:border-primary min-h-11 border-b-2 border-transparent sm:min-h-9"
              >
                {v.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </ScrollFadeX>
        <TabsContent value={view} className="mt-0 space-y-6">
          {children}
        </TabsContent>
      </Tabs>
    </PageShell>
  );
};

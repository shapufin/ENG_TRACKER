/** Organigrama page — route entry, source selector, mobile/desktop switch. */
import React, { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { getErrorStatus } from "@/lib/api";
import { Network, Loader2, AlertCircle } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { PageShell } from "@/components/layout/PageShell";
import {
  useOrganigramaTree,
  useOrganigramaVisibleCharts,
  useOrganigramaPublished,
} from "../hooks/useOrganigramaQueries";
import { collectAlbanianTls, filterByAlbanianTl } from "../components/viewerHelpers";
import { OrgChartPage } from "../components/OrgChartPage";
import { OrgChartMobileList } from "../components/OrgChartMobileList";
import { CustomChartViewer } from "../components/CustomChartViewer";
import type { OrgChart } from "../types";

type SourceOption = { id: "live" | number; label: string };

export const OrganigramaPage: React.FC = () => {
  const tree = useOrganigramaTree();
  const visible = useOrganigramaVisibleCharts();
  const liveTree = tree.isError ? undefined : tree.data;
  const charts = visible.isError ? undefined : visible.data;
  const isSmallScreen = useMediaQuery("(max-width: 767px)");
  const isLandscape = useMediaQuery("(orientation: landscape) and (max-height: 550px)");
  const [liveModeOverride, setLiveModeOverride] = useState<"graph" | "list">("graph");

  // Automatically reset to graph mode when orientation changes
  const [prevLandscape, setPrevLandscape] = useState(isLandscape);
  if (prevLandscape !== isLandscape) {
    setPrevLandscape(isLandscape);
    setLiveModeOverride("graph");
  }

  // Use graphical layout by default across all devices, with optional list toggle
  const isLiveGraphMode = liveModeOverride !== "list";

  const sources = useMemo<SourceOption[]>(() => {
    const list: SourceOption[] = [];
    if (liveTree) {
      list.push({ id: "live", label: "Live company chart" });
    }
    if (charts) {
      for (const chart of charts) {
        list.push({ id: chart.id, label: chart.name });
      }
    }
    return list;
  }, [liveTree, charts]);

  const [userSelection, setUserSelection] = useState<"live" | number | null>(null);

  const selectedId = useMemo<"live" | number>(() => {
    const current = sources.find((s) => s.id === userSelection);
    if (current) return userSelection as "live" | number;
    if (liveTree && liveTree.roots.length > 0) return "live";
    if (charts && charts.length > 0) return charts[0].id;
    return "live";
  }, [userSelection, sources, liveTree, charts]);

  const selectedSource = useMemo(
    () => sources.find((s) => s.id === selectedId) ?? sources[0],
    [sources, selectedId]
  );

  const chartId = selectedId !== "live" ? selectedId : null;
  const selectedChart = useMemo<OrgChart | undefined>(() => {
    if (chartId === null) return undefined;
    return charts?.find((c) => c.id === chartId);
  }, [chartId, charts]);

  const [tlFilter, setTlFilter] = useState<number | null>(null);
  const albanianTls = useMemo(() => collectAlbanianTls(liveTree?.roots ?? []), [liveTree]);
  // A stale choice (the TL left the tree) falls back to everyone.
  const activeTl = albanianTls.some((tl) => tl.id === tlFilter) ? tlFilter : null;
  const liveRoots = useMemo(
    () =>
      activeTl === null
        ? (liveTree?.roots ?? [])
        : filterByAlbanianTl(liveTree?.roots ?? [], activeTl),
    [liveTree, activeTl]
  );

  const published = useOrganigramaPublished(chartId);

  const failures = [
    { label: "live chart", query: tree, message: "Failed to load organizational chart." },
    { label: "chart list", query: visible, message: "The published chart list couldn’t load." },
    { label: "selected chart", query: published, message: "The selected chart couldn’t load." },
  ].filter(({ query }) => query.isError);

  const renderContent = () => {
    if (
      (selectedId === "live" &&
        (tree.isLoading || (!liveTree?.roots.length && visible.isLoading))) ||
      published.isLoading
    ) {
      return (
        <div role="status" className="flex items-center justify-center gap-2 py-12">
          <Loader2 className="h-6 w-6 animate-spin" /> Loading chart…
        </div>
      );
    }
    if (selectedId === "live" ? tree.isError : published.isError || visible.isError) return null;
    if (visible.isError && !liveTree?.roots.length) return null;
    if (selectedId === "live") {
      if (!liveTree || liveTree.roots.length === 0) {
        return (
          <div className="flex h-[calc(100vh-8rem)] flex-col items-center justify-center gap-2">
            <Network className="text-muted-foreground h-8 w-8" />
            <p className="text-muted-foreground text-sm">No organizational data available.</p>
          </div>
        );
      }
      return !isLiveGraphMode ? (
        <OrgChartMobileList
          roots={liveRoots}
          onSwitchToGraph={() => setLiveModeOverride("graph")}
        />
      ) : (
        <OrgChartPage
          roots={liveRoots}
          isLandscape={isLandscape}
          isMobile={isSmallScreen}
          onSwitchToList={isSmallScreen ? () => setLiveModeOverride("list") : undefined}
        />
      );
    }

    if (published.data && selectedChart) {
      return (
        <CustomChartViewer chart={selectedChart} payload={published.data} defaultMode="graph" />
      );
    }

    return null;
  };

  const headerLabel =
    selectedId === "live" ? "Organigrama" : (selectedSource?.label ?? "Organigrama");
  const headerSubtitle =
    selectedId === "live" && liveTree
      ? `${liveTree.total_nodes} nodes · scope: ${liveTree.scope}`
      : selectedChart
        ? `${selectedChart.node_count} nodes · published`
        : "";

  return (
    <PageShell
      title={headerLabel}
      subtitle={headerSubtitle || undefined}
      actions={
        <>
          {selectedId === "live" && albanianTls.length > 1 && (
            <Select
              value={activeTl === null ? "all" : activeTl.toString()}
              onValueChange={(value) => setTlFilter(value === "all" ? null : parseInt(value, 10))}
            >
              <SelectTrigger className="w-full sm:w-[220px]" aria-label="Filter by team leader">
                <SelectValue placeholder="All team leaders" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All team leaders</SelectItem>
                {albanianTls.map((tl) => (
                  <SelectItem key={tl.id} value={tl.id.toString()}>
                    {tl.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {sources.length > 1 && (
            <Select
              value={selectedId === "live" ? "live" : selectedId.toString()}
              onValueChange={(value) => {
                if (value === "live") {
                  setUserSelection("live");
                } else {
                  const id = parseInt(value, 10);
                  if (!Number.isNaN(id)) setUserSelection(id);
                }
              }}
            >
              <SelectTrigger className="w-full sm:w-[220px]" aria-label="Select chart source">
                <SelectValue placeholder="Select a chart" />
              </SelectTrigger>
              <SelectContent>
                {sources.map((s) => (
                  <SelectItem key={s.id} value={s.id === "live" ? "live" : s.id.toString()}>
                    {s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </>
      }
    >
      {failures.map(({ label, query, message }) => {
        const denied = getErrorStatus(query.error) === 403;
        return (
          <div key={label} role="alert" className="mb-3 flex flex-wrap items-center gap-2 text-sm">
            <AlertCircle className="text-destructive size-4" />
            <span>{denied ? "You don’t have access to the " + label + "." : message}</span>
            {!denied && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => void query.refetch()}
                aria-label={"Retry " + label}
              >
                Retry
              </Button>
            )}
          </div>
        );
      })}
      {renderContent()}
    </PageShell>
  );
};

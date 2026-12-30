import React from "react";
import { SegmentedSwitch } from "@/components/ui/SegmentedSwitch";
import { Filter, Flame, Grid2X2, LayoutGrid, List, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GlassCard } from "@/components/ui/GlassCard";
import { SkillsColumnSelector } from "./SkillsColumnSelector";
import type { SkillCoverage, SkillsViewMode } from "../types/skills";

interface SkillsTeamToolbarProps {
  viewMode: SkillsViewMode;
  onViewModeChange: (mode: SkillsViewMode) => void;
  memberCount: number;
  isMobile: boolean;
  onFiltersOpen: () => void;
  coverage: SkillCoverage[];
  visibleSkillIds: Set<number>;
  onVisibleSkillIdsChange: (ids: Set<number>) => void;
}

export const SkillsTeamToolbar: React.FC<SkillsTeamToolbarProps> = ({
  viewMode,
  onViewModeChange,
  memberCount,
  isMobile,
  onFiltersOpen,
  coverage,
  visibleSkillIds,
  onVisibleSkillIdsChange,
}) => (
  <GlassCard className="p-3">
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <span className="text-muted-foreground text-xs font-semibold">View</span>
          <SegmentedSwitch
            ariaLabel="Skills view"
            tone="view"
            className="flex-wrap"
            value={viewMode}
            onChange={onViewModeChange}
            options={[
              {
                value: "matrix",
                label: (
                  <>
                    <Grid2X2 className="h-3.5 w-3.5" aria-hidden="true" /> Matrix
                  </>
                ),
              },
              {
                value: "dense",
                label: (
                  <>
                    <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" /> Dense
                  </>
                ),
              },
              {
                value: "heatmap",
                label: (
                  <>
                    <Flame className="h-3.5 w-3.5" aria-hidden="true" /> Heatmap
                  </>
                ),
              },
              {
                value: "list",
                label: (
                  <>
                    <List className="h-3.5 w-3.5" aria-hidden="true" /> List
                  </>
                ),
              },
            ]}
          />
        </div>
        <span
          className="text-tone-success-text border-tone-success-border bg-tone-success-surface inline-flex min-h-11 items-center gap-2 rounded-full border px-3 text-sm"
          aria-label={`${memberCount} team members loaded`}
        >
          <span
            aria-hidden="true"
            className="bg-tone-success-text h-1.5 w-1.5 animate-pulse rounded-full"
          />
          <Users className="h-4 w-4" aria-hidden="true" />
          {memberCount} Members
        </span>
        {isMobile && (
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={onFiltersOpen}
            aria-label="Filters"
          >
            <Filter className="mr-2 h-4 w-4" aria-hidden="true" /> Filters
          </Button>
        )}
      </div>
      <SkillsColumnSelector
        coverage={coverage}
        visibleSkillIds={visibleSkillIds}
        onVisibleSkillIdsChange={onVisibleSkillIdsChange}
      />
    </div>
  </GlassCard>
);

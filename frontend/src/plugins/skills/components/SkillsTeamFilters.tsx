import React, { useId, useState } from "react";
import { Filter } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GlassCard } from "@/components/ui/GlassCard";
import { Input } from "@/components/ui/input";
import { SearchField } from "@/components/ui/SearchField";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PROFICIENCY_LEVELS } from "../utils/proficiencyLevels";
import { SkillsGapSummary } from "./SkillsGapSummary";
import { SkillsLevelLegend } from "./SkillsLevelLegend";
import { SkillsLeaderFilters, type SkillsLeaderFiltersProps } from "./SkillsLeaderFilters";
import type { SkillCategory, SkillCoverage } from "../types/skills";

interface SkillsTeamFiltersProps {
  search: string;
  onSearchChange: (value: string) => void;
  categoryCode: string;
  onCategoryChange: (code: string) => void;
  minLevel: number | undefined;
  onMinLevelChange: (level: number | undefined) => void;
  maxLevel: number | undefined;
  onMaxLevelChange: (level: number | undefined) => void;
  onReset: () => void;
  categories: SkillCategory[];
  gaps: SkillCoverage[];
  gapThreshold: number | undefined;
  onGapThresholdChange: (threshold: number | undefined) => void;
  gapLoading: boolean;
  gapError: boolean;
  onGapRetry: () => void;
  isMobile: boolean;
  filtersOpen: boolean;
  onFiltersOpenChange: (open: boolean) => void;
  /** HR/admin only: TL and Tech narrowing across every team. */
  leaderFilters?: SkillsLeaderFiltersProps;
  leaderFiltersActive?: boolean;
}

const hasActiveFilters = (
  search: string,
  categoryCode: string,
  minLevel: number | undefined,
  maxLevel: number | undefined
) => !!search || categoryCode !== "all" || minLevel !== undefined || maxLevel !== undefined;

export const SkillsTeamFilters: React.FC<SkillsTeamFiltersProps> = ({
  search,
  onSearchChange,
  categoryCode,
  onCategoryChange,
  minLevel,
  onMinLevelChange,
  maxLevel,
  onMaxLevelChange,
  onReset,
  categories,
  gaps,
  gapThreshold,
  onGapThresholdChange,
  gapLoading,
  gapError,
  onGapRetry,
  isMobile,
  filtersOpen,
  onFiltersOpenChange,
  leaderFilters,
  leaderFiltersActive,
}) => {
  const thresholdId = useId();
  const [thresholdInput, setThresholdInput] = useState(gapThreshold?.toString() ?? "");
  const [thresholdInvalid, setThresholdInvalid] = useState(false);
  const [thresholdBadInput, setThresholdBadInput] = useState(false);
  const [thresholdResetKey, setThresholdResetKey] = useState(0);
  const isActive =
    hasActiveFilters(search, categoryCode, minLevel, maxLevel) ||
    !!leaderFiltersActive ||
    gapThreshold !== undefined ||
    !!thresholdInput ||
    thresholdBadInput ||
    thresholdInvalid;

  const resetThresholdInput = () => {
    setThresholdInput("");
    setThresholdInvalid(false);
    setThresholdBadInput(false);
    setThresholdResetKey((key) => key + 1);
  };

  const resetFilters = () => {
    resetThresholdInput();
    onReset();
  };

  const applyThreshold = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const threshold = Number(thresholdInput);
    if (!Number.isFinite(threshold) || threshold < 1 || threshold > 5) {
      setThresholdInvalid(true);
      return;
    }
    setThresholdInvalid(false);
    onGapThresholdChange(threshold);
  };

  return (
    <>
      {/* The gap controls stay in the Filters card at every viewport size. */}
      <GlassCard className="space-y-3 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-muted-foreground text-xs font-semibold tracking-wider uppercase">
            Filters
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            {!isMobile && <SkillsLevelLegend />}
            {isActive && (
              <Button type="button" variant="ghost" size="sm" onClick={resetFilters}>
                <Filter className="mr-2 h-4 w-4" aria-hidden="true" /> Reset filters
              </Button>
            )}
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(220px,1.5fr)_repeat(3,minmax(140px,1fr))]">
          <div>
            <Label htmlFor="team-search">Search</Label>
            <SearchField
              id="team-search"
              className="mt-1"
              aria-label="Search members or skills"
              value={search}
              onChange={onSearchChange}
              placeholder="Search members or skills..."
            />
          </div>
          <div>
            <Label htmlFor="team-category">Category</Label>
            <Select value={categoryCode} onValueChange={onCategoryChange}>
              <SelectTrigger id="team-category" className="mt-1 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All categories</SelectItem>
                {categories.map((cat) => (
                  <SelectItem key={cat.code} value={cat.code}>
                    {cat.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="team-min-level">Minimum level</Label>
            <Select
              value={minLevel === undefined ? "all" : String(minLevel)}
              onValueChange={(value) =>
                onMinLevelChange(value === "all" ? undefined : Number(value))
              }
            >
              <SelectTrigger id="team-min-level" className="mt-1 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Any minimum</SelectItem>
                {PROFICIENCY_LEVELS.map((level) => (
                  <SelectItem key={level.level} value={String(level.level)}>
                    L{level.level}+
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="team-max-level">Maximum level</Label>
            <Select
              value={maxLevel === undefined ? "all" : String(maxLevel)}
              onValueChange={(value) =>
                onMaxLevelChange(value === "all" ? undefined : Number(value))
              }
            >
              <SelectTrigger id="team-max-level" className="mt-1 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Any maximum</SelectItem>
                {PROFICIENCY_LEVELS.map((level) => (
                  <SelectItem key={level.level} value={String(level.level)}>
                    L{level.level}-
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        {leaderFilters && <SkillsLeaderFilters {...leaderFilters} />}
        <div className="border-line-subtle space-y-2 border-t pt-3">
          <form className="space-y-2" noValidate onSubmit={applyThreshold}>
            <Label htmlFor={thresholdId}>Gap threshold (1–5)</Label>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                key={thresholdResetKey}
                id={thresholdId}
                type="number"
                inputMode="decimal"
                min={1}
                max={5}
                step="any"
                value={thresholdInput}
                onChange={(event) => {
                  setThresholdInput(event.target.value);
                  setThresholdInvalid(false);
                  setThresholdBadInput(Boolean(event.target.validity?.badInput));
                }}
                aria-invalid={thresholdInvalid || undefined}
                aria-describedby={thresholdInvalid ? `${thresholdId}-error` : undefined}
                className="w-24 tabular-nums"
              />
              <Button type="submit" variant="outline" size="control">
                Apply
              </Button>
              {gapThreshold !== undefined && (
                <Button
                  type="button"
                  variant="ghost"
                  size="control"
                  onClick={() => {
                    resetThresholdInput();
                    onGapThresholdChange(undefined);
                  }}
                >
                  Clear
                </Button>
              )}
            </div>
            {thresholdInvalid && (
              <p id={`${thresholdId}-error`} role="alert" className="text-destructive text-sm">
                Enter a number between 1 and 5.
              </p>
            )}
          </form>
          <div aria-live="polite">
            {gapThreshold === undefined ? (
              <p className="text-muted-foreground text-sm">
                Enter a proficiency threshold (1–5) to find skills averaging below it.
              </p>
            ) : gapLoading ? (
              <p className="text-muted-foreground text-sm">Loading skill gaps…</p>
            ) : gapError ? (
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-muted-foreground text-sm">Skill gaps could not be loaded.</p>
                <Button type="button" variant="outline" size="control-xs" onClick={onGapRetry}>
                  Retry
                </Button>
              </div>
            ) : gaps.length === 0 ? (
              <p className="text-muted-foreground text-sm">
                No rated skills average below L{gapThreshold}.
              </p>
            ) : (
              <SkillsGapSummary gaps={gaps} />
            )}
          </div>
        </div>
      </GlassCard>

      {isMobile && (
        <Dialog open={filtersOpen} onOpenChange={onFiltersOpenChange}>
          <DialogContent>
            <DialogHeader className="shrink-0">
              <DialogTitle>Team filters</DialogTitle>
              <DialogDescription>Narrow the team view by proficiency level.</DialogDescription>
            </DialogHeader>
            <div className="no-scrollbar min-h-0 flex-1 space-y-4 overflow-y-auto">
              <SkillsLevelLegend className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 text-xs" />
              <div>
                <Label htmlFor="team-mobile-min-level">Minimum level</Label>
                <Select
                  value={minLevel === undefined ? "all" : String(minLevel)}
                  onValueChange={(value) =>
                    onMinLevelChange(value === "all" ? undefined : Number(value))
                  }
                >
                  <SelectTrigger id="team-mobile-min-level" className="mt-1 min-h-11 w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Any minimum</SelectItem>
                    {PROFICIENCY_LEVELS.map((level) => (
                      <SelectItem key={level.level} value={String(level.level)}>
                        L{level.level}+
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="team-mobile-max-level">Maximum level</Label>
                <Select
                  value={maxLevel === undefined ? "all" : String(maxLevel)}
                  onValueChange={(value) =>
                    onMaxLevelChange(value === "all" ? undefined : Number(value))
                  }
                >
                  <SelectTrigger id="team-mobile-max-level" className="mt-1 min-h-11 w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Any maximum</SelectItem>
                    {PROFICIENCY_LEVELS.map((level) => (
                      <SelectItem key={level.level} value={String(level.level)}>
                        L{level.level}-
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button type="button" className="min-h-11 w-full" onClick={resetFilters}>
                Reset filters
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
};

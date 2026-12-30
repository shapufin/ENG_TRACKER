/** TL scorecard route: the page plus the skills progression card and readiness panel.
 *
 * Lives outside the registry (index.ts) so it can read the plugin slot
 * without an import cycle. The card shows only while the skills plugin
 * declares the tl-scorecard-progression slot, and the panel while it declares
 * tl-scorecard-skills-readiness and the viewer is a leader.
 *
 * A failed load of either is contained by its own boundary.
 * Retry builds a new lazy component, because React caches a rejected lazy
 * import and a retry that only clears the flag would never load the chunk.
 */
import React, { lazy, Suspense } from "react";
import { surface } from "@/components/ui/surface";
import { cn } from "@/lib/utils";
import { usePermissions } from "@/context/PermissionContext";
import { usePlugins } from "@/context/PluginContext";
import type { ProgressionCardProps } from "./skills/components/ProgressionCard";
import type { ScorecardSkillsPanelProps } from "./skills/components/ScorecardSkillsPanel";
import { TLScorecardPage } from "./tl_scorecard/pages/TLScorecardPage";

type CardLoader = () => Promise<{ default: React.ComponentType<ProgressionCardProps> }>;

const loadCard: CardLoader = () =>
  import("./skills/components/ProgressionCard").then((m) => ({ default: m.ProgressionCard }));

type PanelLoader = () => Promise<{ default: React.ComponentType<ScorecardSkillsPanelProps> }>;

const loadPanel: PanelLoader = () =>
  import("./skills/components/ScorecardSkillsPanel").then((m) => ({
    default: m.ScorecardSkillsPanel,
  }));

interface RetryProps<P extends object> {
  load: () => Promise<{ default: React.ComponentType<P> }>;
  cardProps: P;
  message: string;
}

interface RetryState<P extends object> {
  failed: boolean;
  Card: React.LazyExoticComponent<React.ComponentType<P>>;
}

/** Lazy-loads one optional card and contains a failed chunk load to that card. */
class RetryableCard<P extends object> extends React.Component<RetryProps<P>, RetryState<P>> {
  constructor(props: RetryProps<P>) {
    super(props);
    this.state = { failed: false, Card: lazy(props.load) };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  private retry = () => {
    this.setState({ failed: false, Card: lazy(this.props.load) });
  };

  render() {
    if (this.state.failed) {
      return (
        <section
          className={cn(
            surface.card,
            surface.cardRaised,
            "text-card-foreground flex flex-col items-start gap-2 p-4"
          )}
        >
          <p role="alert" className="text-muted-foreground text-sm">
            {this.props.message}
          </p>
          <button
            type="button"
            onClick={this.retry}
            className="text-foreground min-h-11 text-sm font-medium underline underline-offset-4"
          >
            Try again
          </button>
        </section>
      );
    }
    const Card = this.state.Card as React.ComponentType<P>;
    return (
      <Suspense fallback={null}>
        <Card {...this.props.cardProps} />
      </Suspense>
    );
  }
}

export function ProgressionBoundary({
  load = loadCard,
  ...cardProps
}: ProgressionCardProps & { load?: CardLoader }) {
  return (
    <RetryableCard
      load={load}
      cardProps={cardProps}
      message="Skill progression could not be loaded."
    />
  );
}

export function ReadinessBoundary({
  load = loadPanel,
  ...cardProps
}: ScorecardSkillsPanelProps & { load?: PanelLoader }) {
  return (
    <RetryableCard
      load={load}
      cardProps={cardProps}
      message="Skills readiness could not be loaded."
    />
  );
}

export const TLScorecardRoute: React.FC = () => {
  const { getInjectedComponents } = usePlugins();
  const hasProgression = getInjectedComponents("tl-scorecard-progression").length > 0;
  // Only a leader has a readiness cohort; staff receive every slot but the API refuses them.
  const { isTeamLeader } = usePermissions();
  const hasReadiness =
    isTeamLeader && getInjectedComponents("tl-scorecard-skills-readiness").length > 0;
  return (
    <TLScorecardPage
      renderProgression={
        hasProgression
          ? ({ tlId, year }) => <ProgressionBoundary tlId={tlId} year={year} />
          : undefined
      }
      renderSkillsReadiness={hasReadiness ? (args) => <ReadinessBoundary {...args} /> : undefined}
    />
  );
};

/** TL scorecard route: the page plus the skills progression card.
 *
 * Lives outside the registry (index.ts) so it can read the plugin slot
 * without an import cycle. The card shows only while the skills plugin
 * declares the tl-scorecard-progression slot.
 *
 * A failed load of the optional card is contained by ProgressionBoundary.
 * Retry builds a new lazy component, because React caches a rejected lazy
 * import and a retry that only clears the flag would never load the chunk.
 */
import React, { lazy, Suspense } from "react";
import { usePlugins } from "@/context/PluginContext";
import type { ProgressionCardProps } from "./skills/components/ProgressionCard";
import { TLScorecardPage } from "./tl_scorecard/pages/TLScorecardPage";

type CardLoader = () => Promise<{ default: React.ComponentType<ProgressionCardProps> }>;

const loadCard: CardLoader = () =>
  import("./skills/components/ProgressionCard").then((m) => ({ default: m.ProgressionCard }));

interface BoundaryProps {
  tlId: number;
  year: number;
  load?: CardLoader;
}

interface BoundaryState {
  failed: boolean;
  Card: React.LazyExoticComponent<React.ComponentType<ProgressionCardProps>>;
}

export class ProgressionBoundary extends React.Component<BoundaryProps, BoundaryState> {
  constructor(props: BoundaryProps) {
    super(props);
    this.state = { failed: false, Card: this.createCard() };
  }

  static getDerivedStateFromError(): Partial<BoundaryState> {
    return { failed: true };
  }

  private createCard() {
    return lazy(this.props.load ?? loadCard);
  }

  private retry = () => {
    this.setState({ failed: false, Card: this.createCard() });
  };

  render() {
    if (this.state.failed) {
      return (
        <section className="border-line-subtle bg-card text-card-foreground flex flex-col items-start gap-2 rounded-xl border p-4 shadow-[var(--shadow-card)]">
          <p role="alert" className="text-muted-foreground text-sm">
            Skill progression could not be loaded.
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
    const { Card } = this.state;
    return (
      <Suspense fallback={null}>
        <Card tlId={this.props.tlId} year={this.props.year} />
      </Suspense>
    );
  }
}

export const TLScorecardRoute: React.FC = () => {
  const { getInjectedComponents } = usePlugins();
  const hasProgression = getInjectedComponents("tl-scorecard-progression").length > 0;
  return (
    <TLScorecardPage
      renderProgression={
        hasProgression
          ? ({ tlId, year }) => <ProgressionBoundary tlId={tlId} year={year} />
          : undefined
      }
    />
  );
};

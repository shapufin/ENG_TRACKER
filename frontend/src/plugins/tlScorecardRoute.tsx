/** TL scorecard route: the page plus the skills progression card.
 *
 * Lives outside the registry (index.ts) so it can read the plugin slot
 * without an import cycle. The card shows only while the skills plugin
 * declares the tl-scorecard-progression slot. A failed load of the optional
 * card is contained here, so the scorecard itself keeps rendering.
 */
import React, { lazy, Suspense } from "react";
import { usePlugins } from "@/context/PluginContext";
import { TLScorecardPage } from "./tl_scorecard/pages/TLScorecardPage";

const ProgressionCard = lazy(() =>
  import("./skills/components/ProgressionCard").then((m) => ({ default: m.ProgressionCard }))
);

interface BoundaryState {
  failed: boolean;
}

export class ProgressionBoundary extends React.Component<
  { children: React.ReactNode },
  BoundaryState
> {
  state: BoundaryState = { failed: false };

  static getDerivedStateFromError(): BoundaryState {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <section className="border-line-subtle mt-4 flex flex-col items-start gap-2 border-t pt-4">
        <p role="alert" className="text-muted-foreground text-sm">
          Skill progression could not be loaded.
        </p>
        <button
          type="button"
          onClick={() => this.setState({ failed: false })}
          className="text-foreground min-h-11 text-sm font-medium underline underline-offset-4"
        >
          Try again
        </button>
      </section>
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
          ? ({ tlId, year }) => (
              <ProgressionBoundary>
                <Suspense fallback={null}>
                  <ProgressionCard tlId={tlId} year={year} />
                </Suspense>
              </ProgressionBoundary>
            )
          : undefined
      }
    />
  );
};

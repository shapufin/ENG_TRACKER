/** TL scorecard route: the page plus the skills progression card.
 *
 * Lives outside the registry (index.ts) so it can read the plugin slot
 * without an import cycle. The card shows only while the skills plugin
 * declares the tl-scorecard-progression slot.
 */
import React, { lazy, Suspense } from "react";
import { usePlugins } from "@/context/PluginContext";
import { TLScorecardPage } from "./tl_scorecard/pages/TLScorecardPage";

const ProgressionCard = lazy(() =>
  import("./skills/components/ProgressionCard").then((m) => ({ default: m.ProgressionCard }))
);

export const TLScorecardRoute: React.FC = () => {
  const { getInjectedComponents } = usePlugins();
  const hasProgression = getInjectedComponents("tl-scorecard-progression").length > 0;
  return (
    <TLScorecardPage
      renderProgression={
        hasProgression
          ? ({ tlId, year }) => (
              <Suspense fallback={null}>
                <ProgressionCard tlId={tlId} year={year} />
              </Suspense>
            )
          : undefined
      }
    />
  );
};

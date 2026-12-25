import React, { useId } from "react";
import { Button } from "@/components/ui/button";
import { touchTarget } from "@/components/ui/controlSurface";
import { toneSurfaceClass } from "@/components/ui/tone";
import { cn } from "@/lib/utils";
import { valueText } from "./meetingMeta";

interface ConflictNoticeProps {
  conflicts: { field: string; mine: unknown; theirs: unknown }[];
  labelOf: (field: string) => string;
  onResolve: (field: string, choice: "mine" | "theirs") => void;
  ref?: React.Ref<HTMLElement>;
}

/** The same field was changed in another tab or on another device: the writer decides. */
export const ConflictNotice: React.FC<ConflictNoticeProps> = ({
  conflicts,
  labelOf,
  onResolve,
  ref,
}) => {
  const id = useId();
  if (conflicts.length === 0) return null;
  return (
    <section
      ref={ref}
      tabIndex={-1}
      aria-labelledby={id}
      className={cn(
        "focus-visible:ring-ring scroll-mt-32 space-y-3 rounded-xl border p-4 focus-visible:ring-2 focus-visible:outline-hidden",
        toneSurfaceClass.warning
      )}
    >
      <h2 id={id} className="text-sm font-semibold">
        Changed somewhere else too
      </h2>
      {conflicts.map(({ field, mine, theirs }) => (
        <div key={field} className="text-foreground space-y-2">
          <p className="text-sm font-medium">{labelOf(field)}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {(
              [
                ["mine", "Yours", "Keep mine", mine],
                ["theirs", "The other one", "Use the other one", theirs],
              ] as const
            ).map(([choice, title, action, value]) => (
              <div key={choice} className="min-w-0 space-y-2">
                <p className="text-xs font-medium">{title}</p>
                <p className="max-h-40 overflow-y-auto text-sm break-words whitespace-pre-wrap">
                  {valueText(value)}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="control-sm"
                  className={touchTarget}
                  aria-label={`${action}: ${labelOf(field)}`}
                  onClick={() => onResolve(field, choice)}
                >
                  {action}
                </Button>
              </div>
            ))}
          </div>
        </div>
      ))}
    </section>
  );
};

import React from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { toneSurfaceClass, toneTextClass } from "@/components/ui/tone";
import { AlertTriangle, Moon } from "lucide-react";
import { addHoursToTime, isCrossMidnightRange, parseTimeMinutes } from "./hoursLogTimeUtils";

interface HoursLogDurationControlsProps {
  startTime: string;
  endTime: string;
  onEndTimeChange: (nextEndTime: string) => void;
  overlapWarning?: string | null;
  crossMidnightNote?: string;
}

const QUICK_HOURS = [1, 2, 3, 4] as const;

export const HoursLogDurationControls: React.FC<HoursLogDurationControlsProps> = ({
  startTime,
  endTime,
  onEndTimeChange,
  overlapWarning,
  crossMidnightNote,
}) => {
  const startValid = parseTimeMinutes(startTime) !== null;
  const crossesMidnight = isCrossMidnightRange(startTime, endTime);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-muted-foreground mr-1 text-xs font-medium">Quick duration:</span>
          {QUICK_HOURS.map((h) => {
            const nextEnd = addHoursToTime(startTime, h);
            const isActive = nextEnd !== null && nextEnd === endTime;
            return (
              <Button
                key={h}
                type="button"
                variant={isActive ? "secondary" : "outline"}
                size="sm"
                className="h-7 px-2.5 font-mono text-xs tabular-nums"
                disabled={!startValid}
                onClick={() => {
                  if (nextEnd) onEndTimeChange(nextEnd);
                }}
              >
                +{h}h
              </Button>
            );
          })}
        </div>

        {crossesMidnight && (
          <span
            className={cn(toneTextClass.info, "inline-flex items-center gap-1 text-xs font-medium")}
          >
            <Moon className="h-3.5 w-3.5" />
            Crosses midnight (+1d)
          </span>
        )}
      </div>

      {crossesMidnight && crossMidnightNote && (
        <p className="text-muted-foreground text-xs">{crossMidnightNote}</p>
      )}

      {overlapWarning && (
        <div
          role="status"
          className={cn(
            toneSurfaceClass.warning,
            "flex items-start gap-2 rounded-lg border px-3 py-2 text-xs"
          )}
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{overlapWarning}</span>
        </div>
      )}
    </div>
  );
};

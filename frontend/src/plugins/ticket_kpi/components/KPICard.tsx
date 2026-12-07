import React from "react";
import { ArrowDown, ArrowUp, Minus } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { StatCard, STAT_CARD_MICRO_LABEL } from "@/components/ui/StatCard";
import { cn } from "@/lib/utils";
import { toneSurfaceClass } from "@/components/ui/tone";

interface KPICardProps {
  embedded?: boolean;
  title: string;
  value: string | number;
  subtitle: string;
  icon: LucideIcon;
  /** Delta vs previous period. Positive = green for "higher is better" metrics,
   *  green for "lower is better" metrics when `lowerIsBetter` is true. */
  delta?: number | null;
  /** Human-readable label for the delta (e.g. "vs last month"). */
  deltaLabel?: string;
  /** When true, a negative delta is good (e.g. resolution time). */
  lowerIsBetter?: boolean;
  /** TL-flavored cards render a mockup-matching progress bar; Employee cards do not. */
  progressPercent?: number;
  progressColorClass?: string;
  /** Optional tinted icon well (tone classes). Omit = bare icon (backward compatible). */
  iconWellClass?: string;
  /** Glyph color inside the well. Omit = StatCard default. */
  iconColorClass?: string;
}

export const KPICard: React.FC<KPICardProps> = ({
  embedded = false,
  title,
  value,
  subtitle,
  icon: Icon,
  delta,
  deltaLabel,
  lowerIsBetter = false,
  progressPercent,
  progressColorClass,
  iconWellClass,
  iconColorClass,
}) => {
  const hasDelta = delta !== undefined && delta !== null && Number.isFinite(delta);
  const isPositive = hasDelta && delta! > 0;
  const isNegative = hasDelta && delta! < 0;
  const isGood = hasDelta && (lowerIsBetter ? isNegative : isPositive);
  const isBad = hasDelta && (lowerIsBetter ? isPositive : isNegative);

  const deltaContent = hasDelta ? (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 font-medium",
        isGood && toneSurfaceClass.success,
        isBad && toneSurfaceClass.danger,
        !isGood && !isBad && "bg-muted text-muted-foreground"
      )}
      title={deltaLabel}
    >
      {isPositive && <ArrowUp className="h-3 w-3" />}
      {isNegative && <ArrowDown className="h-3 w-3" />}
      {!isPositive && !isNegative && <Minus className="h-3 w-3" />}
      {isPositive ? "+" : ""}
      {Number.isInteger(delta) ? delta : delta!.toFixed(1)}
    </span>
  ) : null;

  if (embedded) {
    return (
      <div className="min-w-0 space-y-1">
        <div className="text-foreground flex items-center gap-2 text-sm font-medium">
          <Icon className="text-muted-foreground h-4 w-4 shrink-0" aria-hidden="true" />
          {title}
        </div>
        <div className="text-xl font-semibold break-words tabular-nums">{value}</div>
        <div className="text-muted-foreground flex flex-wrap items-center gap-2 text-xs">
          <span>{subtitle}</span>
          {deltaContent}
        </div>
      </div>
    );
  }

  return (
    <StatCard
      label={title}
      labelClassName={STAT_CARD_MICRO_LABEL}
      value={value}
      icon={Icon}
      iconColorClass={iconColorClass ?? "text-muted-foreground"}
      iconWellClass={iconWellClass}
      trend={
        <>
          <span>{subtitle}</span>
          {deltaContent && <span className="ml-2">{deltaContent}</span>}
        </>
      }
      progressPercent={progressPercent}
      progressColorClass={progressColorClass}
    />
  );
};

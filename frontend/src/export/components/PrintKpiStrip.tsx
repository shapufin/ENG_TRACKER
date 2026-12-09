import { toneFillClass, type Tone } from "@/components/ui/tone";
import { cn } from "@/lib/utils";

type PrintKpi = {
  label: string;
  value: string | number;
  tone?: Tone;
  delta?: string;
};

/** `compact` fits long figures such as money into a four-up tile. */
export function PrintKpiStrip({
  items,
  compact,
}: {
  items: readonly PrintKpi[];
  compact?: boolean;
}) {
  return (
    <dl className={cn("print-kpi-strip", compact && "print-kpi-strip-compact")}>
      {items.map(({ label, value, delta, tone = "accent" }) => (
        <div className="print-kpi print-card" key={label}>
          <div className={cn("print-kpi-accent", toneFillClass[tone])} aria-hidden="true" />
          <dt>{label}</dt>
          <dd className="print-kpi-value font-mono tabular-nums">{value}</dd>
          {delta && <dd className="print-kpi-delta">{delta}</dd>}
        </div>
      ))}
    </dl>
  );
}

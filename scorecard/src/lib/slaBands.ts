/** Single SLA threshold source for the Performance pages. */
export const SLA_TARGET_PCT = 94;
export const SLA_RISK_PCT = 88;

export type SlaBand = 'on-target' | 'watch' | 'risk' | 'none';

export function slaBand(pct: number | null): SlaBand {
  if (pct === null) return 'none';
  if (pct >= SLA_TARGET_PCT) return 'on-target';
  if (pct >= SLA_RISK_PCT) return 'watch';
  return 'risk';
}

export const SLA_TEXT_CLASS: Record<SlaBand, string> = {
  none: 'text-slate-400',
  'on-target': 'text-emerald-700',
  watch: 'text-amber-700',
  risk: 'text-red-700',
};

export const SLA_BAR_CLASS: Record<SlaBand, string> = {
  none: 'bg-slate-200',
  'on-target': 'bg-emerald-600',
  watch: 'bg-amber-500',
  risk: 'bg-red-600',
};

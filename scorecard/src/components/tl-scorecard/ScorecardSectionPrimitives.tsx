import type { ReactNode } from 'react';
import { cn } from '@/src/lib/utils';

export const ELEVATED_CARD_CLASS =
  'rounded-xl border border-slate-200/85 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_4px_12px_-3px_rgba(15,23,42,0.05)]';

export const ELEVATED_INTERACTIVE_CARD_CLASS =
  'rounded-xl border border-slate-200/85 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_4px_12px_-3px_rgba(15,23,42,0.05)] transition-[transform,box-shadow,border-color] duration-150 hover:-translate-y-0.5 hover:border-slate-300/90 hover:shadow-[0_4px_12px_rgba(15,23,42,0.06),0_10px_20px_-6px_rgba(15,23,42,0.07)]';

export const TINTED_HEADER_CLASS =
  'border-b border-slate-200/80 bg-slate-50/90 px-4 py-2.5';

export const RECESSED_WELL_CLASS =
  'rounded-lg border border-slate-200/80 bg-slate-50/75 p-3';

export type IconWellTone = 'emerald' | 'blue' | 'amber' | 'red' | 'slate';

const ICON_WELL_TONES: Record<IconWellTone, string> = {
  emerald: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/70',
  blue: 'bg-blue-50 text-blue-700 ring-1 ring-blue-200/70',
  amber: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200/70',
  red: 'bg-red-50 text-red-700 ring-1 ring-red-200/70',
  slate: 'bg-slate-100 text-slate-600 ring-1 ring-slate-200/80',
};

export function IconWell({
  tone = 'slate',
  children,
  className,
}: {
  tone?: IconWellTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg',
        ICON_WELL_TONES[tone],
        className
      )}
    >
      {children}
    </span>
  );
}

interface SectionBandProps {
  title: string;
  description?: string;
  actions?: ReactNode;
  divider?: boolean;
  children: ReactNode;
  className?: string;
}

export function SectionBand({
  title,
  description,
  actions,
  divider = false,
  children,
  className,
}: SectionBandProps) {
  return (
    <section
      className={cn(
        'space-y-3',
        divider && 'border-t border-slate-200/90 pt-5',
        className
      )}
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-[14px] font-semibold tracking-tight text-slate-900 sm:text-[15px]">
            {title}
          </h2>
          {description && (
            <p className="mt-0.5 text-[11px] text-slate-500">{description}</p>
          )}
        </div>
        {actions && (
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {actions}
          </div>
        )}
      </div>
      {children}
    </section>
  );
}

import { useMemo, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/src/components/ui/dialog';
import { SCORECARD_MONTHLY_TREND } from '@/src/data/mockTlScorecardData';

interface ScorecardVisualizeModalProps {
  open: boolean;
  year: string;
  currentEngagement: number;
  currentOneOnOnePct: number;
  managerSyncsYtd: number;
  onClose: () => void;
}

export function ScorecardVisualizeModal({
  open,
  year,
  currentEngagement,
  currentOneOnOnePct,
  managerSyncsYtd,
  onClose,
}: ScorecardVisualizeModalProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const series = useMemo(
    () =>
      SCORECARD_MONTHLY_TREND.map((pt, idx) =>
        idx === SCORECARD_MONTHLY_TREND.length - 1
          ? {
              ...pt,
              engagement: currentEngagement,
              oneOnOnePct: Math.round(currentOneOnOnePct),
            }
          : pt
      ),
    [currentEngagement, currentOneOnOnePct]
  );

  const avgEngagement = useMemo(
    () => (series.reduce((s, p) => s + p.engagement, 0) / series.length).toFixed(1),
    [series]
  );
  const avgCompliance = useMemo(
    () => Math.round(series.reduce((s, p) => s + p.oneOnOnePct, 0) / series.length),
    [series]
  );

  const activePoint = hoveredIdx !== null ? series[hoveredIdx] : series[series.length - 1];

  // SVG chart dimensions
  const width = 620;
  const height = 220;
  const padL = 36;
  const padR = 16;
  const padT = 18;
  const padB = 30;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const colW = plotW / series.length;

  const linePath = series
    .map((pt, i) => {
      const x = padL + i * colW + colW / 2;
      // Map engagement 7.0..10.0 to plot height
      const norm = Math.max(0, Math.min(1, (pt.engagement - 7) / 3));
      const y = padT + plotH - norm * plotH;
      return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="sm:max-w-[700px]">
        <DialogHeader>
          <DialogTitle>TL Scorecard Trend — {year}</DialogTitle>
          <DialogDescription>
            12-month Approval Engagement score (0–10) alongside monthly 1-on-1 compliance (%).
          </DialogDescription>
        </DialogHeader>

        {/* Flat 3-Column Summary Strip */}
        <div className="grid grid-cols-3 divide-x divide-slate-200/80 overflow-hidden rounded-xl border border-slate-200/90 bg-slate-50/50">
          <div className="px-4 py-3">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              {activePoint.month} Engagement
            </div>
            <div className="mt-1 font-mono text-lg font-semibold text-emerald-700 tabular-nums">
              {activePoint.engagement.toFixed(1)}/10
            </div>
            <div className="text-[11px] text-slate-400">YTD avg {avgEngagement}/10</div>
          </div>
          <div className="px-4 py-3">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              {activePoint.month} 1:1 Compliance
            </div>
            <div className="mt-1 font-mono text-lg font-semibold text-blue-700 tabular-nums">
              {activePoint.oneOnOnePct}%
            </div>
            <div className="text-[11px] text-slate-400">YTD avg {avgCompliance}%</div>
          </div>
          <div className="px-4 py-3">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Manager Syncs
            </div>
            <div className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums">
              {activePoint.syncs}{' '}
              <span className="text-xs font-normal text-slate-400">in {activePoint.month}</span>
            </div>
            <div className="text-[11px] text-slate-400">{managerSyncsYtd} of 26 YTD target</div>
          </div>
        </div>

        {/* Crisp Interactive SVG Chart */}
        <div className="rounded-xl border border-slate-200/90 bg-white p-4">
          <div className="mb-3 flex items-center justify-between text-[11px] text-slate-500">
            <div className="flex items-center gap-4">
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                <span className="h-2.5 w-2.5 rounded-sm bg-blue-500/25 ring-1 ring-blue-500/50" />
                <span>1:1 Compliance (%)</span>
              </span>
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                <span className="h-0.5 w-4 rounded-full bg-emerald-600" />
                <span>Engagement (7.0–10.0)</span>
              </span>
            </div>
            <span className="text-slate-400">Hover any month to inspect</span>
          </div>

          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="h-56 w-full overflow-visible"
            role="img"
            aria-label="12-month TL Scorecard trend chart"
          >
            {/* Horizontal grid lines */}
            {[0, 0.5, 1].map((t) => {
              const y = padT + plotH - t * plotH;
              const label = `${Math.round(t * 100)}%`;
              return (
                <g key={t}>
                  <line
                    x1={padL}
                    x2={width - padR}
                    y1={y}
                    y2={y}
                    style={{ stroke: 'var(--swatch-track)' }}
                    strokeDasharray="3 3"
                  />
                  <text
                    x={padL - 6}
                    y={y + 3}
                    textAnchor="end"
                    className="fill-slate-400 font-mono text-[9px]"
                  >
                    {label}
                  </text>
                </g>
              );
            })}

            {/* 1:1 Compliance Bars */}
            {series.map((pt, i) => {
              const barW = Math.min(26, colW * 0.55);
              const x = padL + i * colW + (colW - barW) / 2;
              const barH = (pt.oneOnOnePct / 100) * plotH;
              const y = padT + plotH - barH;
              const isHovered = hoveredIdx === i;

              return (
                <g
                  key={pt.month}
                  onMouseEnter={() => setHoveredIdx(i)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  className="cursor-pointer"
                >
                  <rect
                    x={padL + i * colW}
                    y={padT}
                    width={colW}
                    height={plotH + padB}
                    fill="transparent"
                  />
                  <rect
                    x={x}
                    y={y}
                    width={barW}
                    height={barH}
                    rx={4}
                    className={
                      isHovered
                        ? 'fill-blue-500/40 transition-colors'
                        : 'fill-blue-500/20 transition-colors'
                    }
                  />
                  <text
                    x={padL + i * colW + colW / 2}
                    y={height - 10}
                    textAnchor="middle"
                    className={
                      isHovered
                        ? 'fill-slate-900 font-mono text-[10px] font-semibold'
                        : 'fill-slate-500 font-mono text-[10px]'
                    }
                  >
                    {pt.month}
                  </text>
                </g>
              );
            })}

            {/* Engagement Smooth Path */}
            <path
              d={linePath}
              fill="none"
              style={{ stroke: 'var(--swatch-emerald)' }}
              strokeWidth={2.25}
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Engagement Points */}
            {series.map((pt, i) => {
              const cx = padL + i * colW + colW / 2;
              const norm = Math.max(0, Math.min(1, (pt.engagement - 7) / 3));
              const cy = padT + plotH - norm * plotH;
              const isHovered = hoveredIdx === i;
              return (
                <circle
                  key={`pt-${pt.month}`}
                  cx={cx}
                  cy={cy}
                  r={isHovered ? 4.5 : 3}
                  className="fill-white stroke-emerald-600"
                  strokeWidth={2}
                />
              );
            })}
          </svg>
        </div>
      </DialogContent>
    </Dialog>
  );
}

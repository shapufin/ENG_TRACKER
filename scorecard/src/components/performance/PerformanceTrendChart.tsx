import { useState } from 'react';
import { formatResolutionHours, formatSlaPct } from '@/src/lib/performanceUtils';
import { cn } from '@/src/lib/utils';
import { isActivationKey } from '@/src/lib/keyboardNav';
import type { MonthlyTrendPoint } from '@/src/types/performance';

interface PerformanceTrendChartProps {
  title: string;
  subtitle: string;
  series: MonthlyTrendPoint[];
  activeMonthKey?: string;
  showTeamBenchmark?: boolean;
  onSelectMonth?: (monthKey: string) => void;
  className?: string;
}

const CHART_W = 680;
const CHART_H = 224;
const PAD_TOP = 20;
const PAD_BOTTOM = 28;
const PAD_LEFT = 34;
const PAD_RIGHT = 38;

export function PerformanceTrendChart({
  title,
  subtitle,
  series,
  activeMonthKey,
  showTeamBenchmark = false,
  onSelectMonth,
  className,
}: PerformanceTrendChartProps) {
  const [showTickets, setShowTickets] = useState(true);
  const [showAvgHours, setShowAvgHours] = useState(true);
  const [showBenchmark, setShowBenchmark] = useState(showTeamBenchmark);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const hasAnyData = series.some((p) => p.tickets > 0 || (p.avgResolutionHours ?? 0) > 0);

  const plotW = CHART_W - PAD_LEFT - PAD_RIGHT;
  const plotH = CHART_H - PAD_TOP - PAD_BOTTOM;

  const maxTickets = Math.max(10, ...series.map((p) => p.tickets)) * 1.15;
  const maxHours =
    Math.max(
      4,
      ...series.map((p) => Math.max(p.avgResolutionHours ?? 0, showBenchmark ? p.teamAvgHours ?? 0 : 0))
    ) * 1.2;

  const stepX = series.length > 0 ? plotW / series.length : plotW;
  const barWidth = Math.min(28, Math.max(12, stepX * 0.44));

  const getCenterX = (idx: number) => PAD_LEFT + stepX * idx + stepX / 2;
  const getTicketY = (tickets: number) => PAD_TOP + plotH - (tickets / maxTickets) * plotH;
  const getHoursY = (hours: number) => PAD_TOP + plotH - (hours / maxHours) * plotH;

  // Build SVG path for Average Hours (skipping null months cleanly)
  const buildLinePath = (accessor: (p: MonthlyTrendPoint) => number | null | undefined) => {
    let path = '';
    let drawing = false;
    series.forEach((p, idx) => {
      const val = accessor(p);
      if (val === null || val === undefined) {
        drawing = false;
        return;
      }
      const x = getCenterX(idx);
      const y = getHoursY(val);
      path += `${drawing ? 'L' : 'M'} ${x.toFixed(1)} ${y.toFixed(1)} `;
      drawing = true;
    });
    return path.trim();
  };

  const hoursPath = buildLinePath((p) => p.avgResolutionHours);
  const benchmarkPath = showTeamBenchmark && showBenchmark ? buildLinePath((p) => p.teamAvgHours) : '';

  const activePointIdx =
    hoveredIdx !== null
      ? hoveredIdx
      : activeMonthKey
      ? series.findIndex((p) => p.monthKey === activeMonthKey)
      : series.length - 1;
  const focusedPoint = series[activePointIdx >= 0 ? activePointIdx : series.length - 1] ?? null;

  const gridLines = [0, 0.25, 0.5, 0.75, 1];

  return (
    <section
      className={cn(
        'flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 sm:p-5',
        className
      )}
    >
      {/* Header + Interactive Series Toggles */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
          <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => setShowTickets((v) => !v)}
            aria-pressed={showTickets}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
              showTickets
                ? 'border-blue-200 bg-blue-50/80 text-blue-800'
                : 'border-slate-200 bg-white text-slate-400 hover:text-slate-600'
            )}
          >
            <span
              className={cn(
                'h-2 w-2 rounded-[2px]',
                showTickets ? 'bg-blue-600' : 'bg-slate-300'
              )}
            />
            <span>Tickets</span>
          </button>

          <button
            type="button"
            onClick={() => setShowAvgHours((v) => !v)}
            aria-pressed={showAvgHours}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
              showAvgHours
                ? 'border-emerald-200 bg-emerald-50/80 text-emerald-800'
                : 'border-slate-200 bg-white text-slate-400 hover:text-slate-600'
            )}
          >
            <span
              className={cn(
                'h-0.5 w-3 rounded-full',
                showAvgHours ? 'bg-emerald-600' : 'bg-slate-300'
              )}
            />
            <span>Avg hours</span>
          </button>

          {showTeamBenchmark && (
            <button
              type="button"
              onClick={() => setShowBenchmark((v) => !v)}
              aria-pressed={showBenchmark}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
                showBenchmark
                  ? 'border-slate-300 bg-slate-100 text-slate-700'
                  : 'border-slate-200 bg-white text-slate-400 hover:text-slate-600'
              )}
            >
              <span className="h-0.5 w-3 border-t border-dashed border-slate-500" />
              <span>Team avg</span>
            </button>
          )}
        </div>
      </div>

      {/* Live Readout Strip (zero floating tooltip overlap with curves) */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-1.5 text-xs tabular-nums">
        {focusedPoint ? (
          <>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
              <span className="font-semibold text-slate-900">{focusedPoint.label}</span>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <span className="text-slate-600">
                Tickets:{' '}
                <strong className="font-mono font-semibold text-blue-700">
                  {focusedPoint.tickets}
                </strong>
              </span>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <span className="text-slate-600">
                Avg resolution:{' '}
                <strong className="font-mono font-semibold text-emerald-700">
                  {formatResolutionHours(focusedPoint.avgResolutionHours)}
                </strong>
              </span>
              {focusedPoint.slaPct !== null && (
                <>
                  <span className="hidden text-slate-300 sm:inline" aria-hidden="true">
                    ·
                  </span>
                  <span className="hidden text-slate-600 sm:inline">
                    SLA:{' '}
                    <strong className="font-mono font-semibold text-slate-900">
                      {formatSlaPct(focusedPoint.slaPct)}
                    </strong>
                  </span>
                </>
              )}
            </div>
            {onSelectMonth && (
              <span className="hidden text-[11px] text-slate-400 md:inline">
                Click any month to inspect
              </span>
            )}
          </>
        ) : (
          <span className="text-slate-400">No trend data available</span>
        )}
      </div>

      {/* Responsive SVG Plot */}
      <div className="mt-3 w-full">
        {hasAnyData ? (
          <svg
            viewBox={`0 0 ${CHART_W} ${CHART_H}`}
            className="h-[210px] w-full overflow-visible select-none"
            role="img"
            aria-label={title}
            onMouseLeave={() => setHoveredIdx(null)}
          >
            {/* Horizontal hairline gridlines + dual Y-axis ticks */}
            {gridLines.map((ratio) => {
              const y = PAD_TOP + plotH * (1 - ratio);
              const ticketTick = Math.round(maxTickets * ratio);
              const hourTick = (maxHours * ratio).toFixed(1);
              return (
                <g key={ratio}>
                  <line
                    x1={PAD_LEFT}
                    y1={y}
                    x2={CHART_W - PAD_RIGHT}
                    y2={y}
                    style={{ stroke: ratio === 0 ? 'var(--swatch-slate-light)' : 'var(--swatch-track)' }}
                    strokeDasharray={ratio === 0 ? undefined : '3 3'}
                    strokeWidth={1}
                  />
                  {showTickets && (
                    <text
                      x={PAD_LEFT - 7}
                      y={y + 3.5}
                      textAnchor="end"
                      className="fill-slate-400 font-mono text-[10px]"
                    >
                      {ticketTick}
                    </text>
                  )}
                  {showAvgHours && (
                    <text
                      x={CHART_W - PAD_RIGHT + 7}
                      y={y + 3.5}
                      textAnchor="start"
                      className="fill-emerald-600/80 font-mono text-[10px]"
                    >
                      {hourTick}h
                    </text>
                  )}
                </g>
              );
            })}

            {/* Ticket volume bars */}
            {showTickets &&
              series.map((p, idx) => {
                const cx = getCenterX(idx);
                const topY = getTicketY(p.tickets);
                const h = Math.max(0, PAD_TOP + plotH - topY);
                const isActive = p.monthKey === activeMonthKey;
                const isHovered = hoveredIdx === idx;
                return (
                  <rect
                    key={`bar-${p.monthKey}`}
                    x={cx - barWidth / 2}
                    y={topY}
                    width={barWidth}
                    height={h}
                    rx={3}
                    className={cn(
                      'transition-colors duration-150',
                      isActive || isHovered ? 'fill-blue-600/85' : 'fill-blue-500/25'
                    )}
                  />
                );
              })}

            {/* Optional dashed Team Benchmark line */}
            {benchmarkPath && (
              <path
                d={benchmarkPath}
                fill="none"
                style={{ stroke: 'var(--swatch-axis)' }}
                strokeWidth={1.5}
                strokeDasharray="4 4"
              />
            )}

            {/* Average resolution hours line & points */}
            {showAvgHours && hoursPath && (
              <>
                <path
                  d={hoursPath}
                  fill="none"
                  style={{ stroke: 'var(--swatch-emerald)' }}
                  strokeWidth={2.25}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {series.map((p, idx) => {
                  if (p.avgResolutionHours === null) return null;
                  const cx = getCenterX(idx);
                  const cy = getHoursY(p.avgResolutionHours);
                  const isFocused = hoveredIdx === idx || p.monthKey === activeMonthKey;
                  return (
                    <circle
                      key={`pt-${p.monthKey}`}
                      cx={cx}
                      cy={cy}
                      r={isFocused ? 4.5 : 3}
                      className={cn(
                        'transition-all duration-150',
                        isFocused
                          ? 'fill-emerald-600 stroke-white stroke-[2]'
                          : 'fill-white stroke-emerald-600 stroke-[2]'
                      )}
                    />
                  );
                })}
              </>
            )}

            {/* Interactive Hover / Click Hit Columns + X-axis Labels */}
            {series.map((p, idx) => {
              const colX = PAD_LEFT + stepX * idx;
              const cx = getCenterX(idx);
              const isSelected = p.monthKey === activeMonthKey;
              const isHovered = hoveredIdx === idx;

              return (
                <g
                  key={`hit-${p.monthKey}`}
                  role={onSelectMonth ? 'button' : undefined}
                  tabIndex={onSelectMonth ? 0 : undefined}
                  aria-label={onSelectMonth ? `Show ${p.monthKey}` : undefined}
                  aria-pressed={onSelectMonth ? isSelected : undefined}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onFocus={() => setHoveredIdx(idx)}
                  onClick={() => onSelectMonth?.(p.monthKey)}
                  onKeyDown={(e) => {
                    if (onSelectMonth && isActivationKey(e.key)) {
                      e.preventDefault();
                      onSelectMonth(p.monthKey);
                    }
                  }}
                  className={onSelectMonth ? 'cursor-pointer' : undefined}
                >
                  {(isHovered || isSelected) && (
                    <line
                      x1={cx}
                      y1={PAD_TOP}
                      x2={cx}
                      y2={PAD_TOP + plotH}
                      style={{ stroke: isSelected ? 'var(--swatch-blue)' : 'var(--swatch-slate-light)' }}
                      strokeOpacity={isSelected ? 0.35 : 0.7}
                      strokeWidth={1}
                    />
                  )}
                  <rect
                    x={colX}
                    y={PAD_TOP}
                    width={stepX}
                    height={plotH + PAD_BOTTOM}
                    fill="transparent"
                  />
                  <text
                    x={cx}
                    y={CHART_H - 8}
                    textAnchor="middle"
                    className={cn(
                      'font-sans text-[10.5px] transition-colors',
                      isSelected
                        ? 'fill-blue-700 font-semibold'
                        : isHovered
                        ? 'fill-slate-900 font-medium'
                        : 'fill-slate-500'
                    )}
                  >
                    {p.label}
                  </text>
                </g>
              );
            })}
          </svg>
        ) : (
          <div className="flex h-[200px] items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/50 text-xs text-slate-400">
            No ticket trend data recorded for this window yet.
          </div>
        )}
      </div>
    </section>
  );
}

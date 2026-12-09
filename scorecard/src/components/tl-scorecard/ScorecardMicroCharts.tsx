import { cn } from '@/src/lib/utils';

interface ProgressRingProps {
  percent: number;
  size?: number;
  strokeWidth?: number;
  trackClass?: string;
  indicatorClass?: string;
  label?: string;
  labelClass?: string;
  className?: string;
}

/** Crisp inline SVG circular progress ring for SLA, Engagement, and Cadence gauges */
export function ProgressRing({
  percent,
  size = 44,
  strokeWidth = 4,
  trackClass = 'stroke-slate-200/80',
  indicatorClass = 'stroke-emerald-600',
  label,
  labelClass = 'text-[10px] font-bold text-slate-800',
  className,
}: ProgressRingProps) {
  const clamped = Math.max(0, Math.min(100, percent));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - clamped / 100);

  return (
    <div
      className={cn('relative inline-flex shrink-0 items-center justify-center', className)}
      style={{ width: size, height: size }}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="-rotate-90"
        aria-hidden="true"
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={strokeWidth}
          className={trackClass}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          strokeLinecap="round"
          className={cn('transition-[stroke-dashoffset] duration-500 ease-out', indicatorClass)}
        />
      </svg>
      {label !== undefined && (
        <span className={cn('absolute font-mono tabular-nums leading-none', labelClass)}>
          {label}
        </span>
      )}
    </div>
  );
}

interface DonutSegment {
  label: string;
  value: number;
  color: string;
}

interface DonutBreakdownProps {
  segments: DonutSegment[];
  centerValue: string | number;
  centerSublabel?: string;
  size?: number;
  strokeWidth?: number;
}

/** Multi-segment live SVG donut chart (used for Seniority Mix distribution) */
export function DonutBreakdown({
  segments,
  centerValue,
  centerSublabel,
  size = 86,
  strokeWidth = 10,
}: DonutBreakdownProps) {
  const total = Math.max(
    1,
    segments.reduce((sum, seg) => sum + seg.value, 0)
  );
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  let cumulative = 0;

  return (
    <div
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="-rotate-90"
        role="img"
        aria-label="Seniority distribution donut chart"
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          style={{ stroke: 'var(--swatch-track)' }}
          strokeWidth={strokeWidth}
        />
        {segments
          .filter((seg) => seg.value > 0)
          .map((seg) => {
            const frac = seg.value / total;
            const segLen = frac * circumference;
            const dashArray = `${Math.max(0, segLen - 1.5)} ${circumference}`;
            const dashOffset = -cumulative * circumference;
            cumulative += frac;
            return (
              <circle
                key={seg.label}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                style={{ stroke: seg.color }}
                strokeWidth={strokeWidth}
                strokeDasharray={dashArray}
                strokeDashoffset={dashOffset}
                className="transition-all duration-500 ease-out"
              />
            );
          })}
      </svg>
      <div className="absolute flex flex-col items-center justify-center text-center leading-none">
        <span className="font-mono text-base font-bold text-slate-900 tabular-nums">
          {centerValue}
        </span>
        {centerSublabel && (
          <span className="mt-0.5 text-[9px] font-medium text-slate-400">{centerSublabel}</span>
        )}
      </div>
    </div>
  );
}

interface MiniSparklineProps {
  values: number[];
  width?: number;
  height?: number;
  stroke?: string;
  fill?: string;
  className?: string;
}

/** Crisp inline SVG trend sparkline with subtle gradient wash */
export function MiniSparkline({
  values,
  width = 112,
  height = 30,
  stroke = 'var(--swatch-emerald)',
  fill = 'rgba(5, 150, 105, 0.12)',
  className,
}: MiniSparklineProps) {
  if (values.length < 2) return null;
  const min = Math.min(...values) - 0.3;
  const max = Math.max(...values) + 0.2;
  const range = Math.max(0.1, max - min);
  const padY = 4;
  const plotH = height - padY * 2;
  const stepX = width / (values.length - 1);

  const points = values.map((v, idx) => {
    const x = idx * stepX;
    const y = padY + plotH - ((v - min) / range) * plotH;
    return { x, y };
  });

  const lineD = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
  const areaD = `${lineD} L ${width} ${height} L 0 ${height} Z`;
  const last = points[points.length - 1];

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={cn('overflow-visible shrink-0', className)}
      aria-hidden="true"
    >
      <path d={areaD} fill={fill} />
      <path
        d={lineD}
        fill="none"
        style={{ stroke }}
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx={last.x} cy={last.y} r={2.5} className="fill-white" style={{ stroke }} strokeWidth={1.75} />
    </svg>
  );
}

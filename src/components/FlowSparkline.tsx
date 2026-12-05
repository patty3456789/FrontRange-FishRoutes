import { ArrowDownRight, ArrowRight, ArrowUpRight } from 'lucide-react';
import type { FlowPoint } from '../types';
import { formatCfs } from '../utils/geo';

interface FlowSparklineProps {
  points: FlowPoint[];
  delta24hCfs: number | null;
  min24hCfs: number | null;
  max24hCfs: number | null;
}

export function FlowSparkline({
  points,
  delta24hCfs,
  min24hCfs,
  max24hCfs,
}: FlowSparklineProps) {
  if (points.length < 2) {
    return (
      <div className="pt-3 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
        24-hour flow trend unavailable for this station.
      </div>
    );
  }

  const width = 280;
  const height = 56;
  const padX = 4;
  const padY = 6;

  const vals = points.map((p) => p.cfs);
  const rawMin = Math.min(...vals);
  const rawMax = Math.max(...vals);
  const range = rawMax - rawMin || Math.max(rawMax * 0.1, 1);

  const coords = points.map((p, i) => {
    const x = padX + (i / (points.length - 1)) * (width - padX * 2);
    const y = padY + (1 - (p.cfs - rawMin) / range) * (height - padY * 2);
    return { x, y };
  });

  const linePath = coords
    .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');

  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${height} L ${coords[0].x.toFixed(1)} ${height} Z`;

  const delta = delta24hCfs ?? 0;
  const isRising = delta > 2;
  const isFalling = delta < -2;

  const trendLabel = isRising
    ? `+${formatCfs(delta)} CFS (rising)`
    : isFalling
    ? `-${formatCfs(Math.abs(delta))} CFS (dropping)`
    : 'Steady (24h)';

  const trendColor = isRising
    ? 'text-amber-700 dark:text-amber-400'
    : isFalling
    ? 'text-sky-700 dark:text-sky-400'
    : 'text-emerald-700 dark:text-emerald-400';

  const strokeHex = isRising ? '#d97706' : isFalling ? '#0284c7' : '#0d9488';

  return (
    <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
      <div className="flex items-center justify-between gap-2 mb-1.5 text-xs">
        <span className="font-medium text-slate-600 dark:text-slate-300">24h Flow Trend</span>
        <span className={`inline-flex items-center gap-1 font-mono tabular-nums font-medium ${trendColor}`}>
          {isRising ? (
            <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
          ) : isFalling ? (
            <ArrowDownRight className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          {trendLabel}
        </span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-14 overflow-visible"
        role="img"
        aria-label={`24 hour flow trend from ${formatCfs(min24hCfs)} to ${formatCfs(max24hCfs)} CFS`}
      >
        <defs>
          <linearGradient id="frflow-spark-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={strokeHex} stopOpacity="0.22" />
            <stop offset="100%" stopColor={strokeHex} stopOpacity="0.01" />
          </linearGradient>
        </defs>
        <path d={areaPath} fill="url(#frflow-spark-fill)" />
        <path
          d={linePath}
          fill="none"
          stroke={strokeHex}
          strokeWidth="2.25"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle
          cx={coords[coords.length - 1].x}
          cy={coords[coords.length - 1].y}
          r="3.5"
          fill={strokeHex}
          stroke="#ffffff"
          strokeWidth="1.5"
        />
      </svg>

      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-1">
        <span>24h ago</span>
        <span>
          Low {formatCfs(min24hCfs)} · High {formatCfs(max24hCfs)} CFS
        </span>
        <span>Now</span>
      </div>
    </div>
  );
}

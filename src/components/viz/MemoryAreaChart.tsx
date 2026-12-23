import { formatMemoryInline } from '../../lib/format';
import type { MemorySample } from '../../types/domain';

interface MemoryAreaChartProps {
  title: string;
  samples: MemorySample[];
  subtitle?: string;
}

function linearPath(points: Array<[number, number]>): string {
  if (points.length === 0) return '';
  let d = `M ${points[0][0]},${points[0][1]}`;
  for (let i = 1; i < points.length; i++) {
    d += ` L ${points[i][0]},${points[i][1]}`;
  }
  return d;
}

export function MemoryAreaChart({ title, samples, subtitle }: MemoryAreaChartProps) {
  const safe =
    samples.length >= 2
      ? samples
      : [
          { ts: 1, label: 'Start', totalMb: 1200, activeMb: 800, idleMb: 400, byBrowser: [] },
          { ts: 2, label: 'Now', totalMb: 1200, activeMb: 800, idleMb: 400, byBrowser: [] },
        ];

  const width = 560;
  const height = 186;
  const padLeft = 42;
  const padRight = 14;
  const padTop = 26;
  const padBottom = 24;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const rawMax = Math.max(...safe.map((s) => s.totalMb), 1000);
  const maxVal = Math.ceil((rawMax * 1.1) / 2048) * 2048;

  const totalPts: Array<[number, number]> = safe.map((s, idx) => [
    padLeft + (idx / (safe.length - 1)) * plotW,
    padTop + plotH - (s.totalMb / maxVal) * plotH,
  ]);
  const idlePts: Array<[number, number]> = safe.map((s, idx) => [
    padLeft + (idx / (safe.length - 1)) * plotW,
    padTop + plotH - (s.idleMb / maxVal) * plotH,
  ]);

  let peakIdx = 0;
  for (let i = 1; i < safe.length; i++) {
    if (safe[i].totalMb > safe[peakIdx].totalMb) peakIdx = i;
  }
  const peakPoint = totalPts[peakIdx];
  const peakSample = safe[peakIdx];
  const latest = safe[safe.length - 1];

  const totalLine = linearPath(totalPts);
  const totalArea = `${totalLine} L ${totalPts[totalPts.length - 1][0]},${padTop + plotH} L ${totalPts[0][0]},${padTop + plotH} Z`;
  const idleLine = linearPath(idlePts);
  const idleArea = `${idleLine} L ${idlePts[idlePts.length - 1][0]},${padTop + plotH} L ${idlePts[0][0]},${padTop + plotH} Z`;

  const gridLevels = [0, 0.5, 1];
  const badgeX = Math.min(Math.max(peakPoint[0] - 32, padLeft), width - padRight - 66);

  return (
    <article className="rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--bg-surface)] p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
            {title}
          </h2>
          <p className="mt-0.5 text-[13px] text-[var(--ink-muted)]">
            {subtitle ?? `Peak ${formatMemoryInline(peakSample.totalMb)} at ${peakSample.label}`}
          </p>
        </div>

        <div className="flex items-center gap-4 text-[12px] text-[var(--ink-secondary)]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-[2px] bg-[var(--accent-pine)]" />
            <span className="tabular-nums">Total {formatMemoryInline(latest.totalMb)}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-[2px] bg-[var(--accent-vermilion)]" />
            <span className="tabular-nums">Idle {formatMemoryInline(latest.idleMb)}</span>
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="mt-4 h-[196px] w-full"
        role="img"
        aria-label={`${title} peaking at ${formatMemoryInline(peakSample.totalMb)}`}
      >
        <defs>
          <linearGradient id="pine-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#204e46" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#204e46" stopOpacity="0.02" />
          </linearGradient>
          <linearGradient id="vermilion-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#d14d2b" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#d14d2b" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {gridLevels.map((lvl) => {
          const y = padTop + plotH - lvl * plotH;
          const gb = ((maxVal * lvl) / 1024).toFixed(0);
          return (
            <g key={lvl}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke="#e2dfd7"
                strokeWidth="1"
              />
              <text
                x={padLeft - 8}
                y={y + 4}
                textAnchor="end"
                fontSize="11"
                fill="#6c6a61"
                fontFamily="JetBrains Mono, monospace"
              >
                {gb}G
              </text>
            </g>
          );
        })}

        <line
          x1={peakPoint[0]}
          y1={padTop}
          x2={peakPoint[0]}
          y2={padTop + plotH}
          stroke="#c8c4b8"
          strokeWidth="1"
          strokeDasharray="3 3"
        />

        <path d={totalArea} fill="url(#pine-fill)" />
        <path d={totalLine} fill="none" stroke="#204e46" strokeWidth="2" />

        <path d={idleArea} fill="url(#vermilion-fill)" />
        <path d={idleLine} fill="none" stroke="#d14d2b" strokeWidth="1.75" />

        <circle
          cx={peakPoint[0]}
          cy={peakPoint[1]}
          r="4"
          fill="#ffffff"
          stroke="#204e46"
          strokeWidth="2"
        />

        <rect x={badgeX} y={4} width="64" height="20" rx="5" fill="#17201e" />
        <text
          x={badgeX + 32}
          y={17.5}
          textAnchor="middle"
          fontSize="11"
          fontWeight="500"
          fill="#f4f3ef"
          fontFamily="JetBrains Mono, monospace"
        >
          {formatMemoryInline(peakSample.totalMb)}
        </text>

        <text
          x={padLeft}
          y={height - 5}
          fontSize="11"
          fill="#6c6a61"
          fontFamily="JetBrains Mono, monospace"
        >
          {safe[0].label}
        </text>
        <text
          x={width - padRight}
          y={height - 5}
          textAnchor="end"
          fontSize="11"
          fill="#6c6a61"
          fontFamily="JetBrains Mono, monospace"
        >
          {latest.label}
        </text>
      </svg>
    </article>
  );
}

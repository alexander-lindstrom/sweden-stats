import React, { useEffect, useMemo, useState } from 'react';
import type { AdminLevel, DatasetResult } from '@/datasets/types';
import type { ColorLegendSpec } from '@/hooks/useDatasetFetch';
import { PARTY_CODES, PARTY_COLORS, PARTY_LABELS } from '@/datasets/parties';
import { SectionLabel } from '@/components/ui/SectionLabel';
import { formatCompact, formatNumber } from '@/utils/format';
import { loadExtents } from './featureExtents';
import { isMapLevel } from './mapLevels';
import { NO_DATA } from './mapColors';

interface MapLegendProps {
  data:   DatasetResult | null;
  legend: ColorLegendSpec | null;
  level:  AdminLevel;
  year?:  number;
}

const STEP_HEIGHT     = 18;
const BAR_WIDTH       = 14;
const GRADIENT_HEIGHT = 96;
const STOPS           = 12;

/** Legend numbers: compact for large counts, decimals kept for small values. */
const fmt = (n: number) => (Math.abs(n) >= 10_000 ? formatCompact(n) : formatNumber(n));

/** What the colours show, then what qualifies it (unit, year), each part once. */
function LegendTitle({ label, detail }: { label: string; detail: (string | number | undefined)[] }) {
  const parts = detail.filter(part => part !== undefined && part !== '');
  return (
    <div className="flex flex-col">
      <SectionLabel className="leading-tight whitespace-normal">{label}</SectionLabel>
      {parts.length > 0 && (
        <span className="text-[11px] leading-tight text-slate-500">{parts.join(' · ')}</span>
      )}
    </div>
  );
}

function EmptyLegend() {
  return (
    <div className="flex flex-col items-center justify-center h-full text-slate-400 text-sm text-center p-4">
      Välj ett dataset för att visa teckenförklaringen.
    </div>
  );
}

/** How many of the level's areas the dataset has nothing for, once the level's codes are known. */
function useMissingCount(level: AdminLevel, has: (code: string) => boolean): number {
  const [codes, setCodes] = useState<string[] | null>(null);
  useEffect(() => {
    setCodes(null);
    if (!isMapLevel(level)) { return; }
    let stale = false;
    loadExtents(level).then(table => { if (!stale) { setCodes(Object.keys(table)); } }, () => {});
    return () => { stale = true; };
  }, [level]);
  return useMemo(() => (codes ? codes.filter(code => !has(code)).length : 0), [codes, has]);
}

function NoDataRow({ count, size = BAR_WIDTH }: { count: number; size?: number }) {
  if (count === 0) { return null; }
  return (
    <div className="flex items-center gap-2">
      <span className="rounded-sm flex-shrink-0" style={{ width: size, height: size, backgroundColor: NO_DATA }} />
      <span className="text-[11px] text-slate-500">Ingen data</span>
    </div>
  );
}

/**
 * The classes as one stepped bar, highest on top, with each boundary labelled once
 * where two classes meet and the data's extremes at the ends.
 */
function ClassedLegend({ breaks, colors, extent }: { breaks: number[]; colors: string[]; extent: [number, number] }) {
  const k = colors.length;
  // Top to bottom: the maximum, the class boundaries from the highest down, the minimum.
  const ticks = [extent[1], ...breaks.slice().reverse(), extent[0]];
  return (
    // Every label centres on its boundary, so the end labels overhang the bar by half a line.
    <div className="flex gap-2 my-1.5" style={{ height: k * STEP_HEIGHT }}>
      <div className="flex flex-col rounded-sm overflow-hidden flex-shrink-0" style={{ width: BAR_WIDTH }}>
        {colors.slice().reverse().map((color, i) => (
          <span key={i} style={{ height: STEP_HEIGHT, backgroundColor: color }} />
        ))}
      </div>
      <div className="relative min-w-[2.5rem]">
        {ticks.map((value, i) => {
          const end = i === 0 || i === k;
          return (
            <span
              key={i}
              className={`absolute left-0 text-[11px] leading-none tabular-nums whitespace-nowrap ${end ? 'text-slate-400' : 'text-slate-700'}`}
              style={{ top: i * STEP_HEIGHT, transform: 'translateY(-50%)' }}
            >
              {fmt(value)}
            </span>
          );
        })}
      </div>
    </div>
  );
}

/** Continuous bar for diverging and per-party scales. The centre label sits at the centre value. */
function GradientLegend({ domain, center, scale }: {
  domain: [number, number];
  center?: number;
  scale:  (value: number) => string;
}) {
  const [minVal, maxVal] = domain;
  const stops = Array.from({ length: STOPS }, (_, i) => {
    const t     = i / (STOPS - 1);
    const value = maxVal - t * (maxVal - minVal);
    return { offset: `${t * 100}%`, color: scale(value) };
  });

  const span      = maxVal - minVal || 1;
  const midVal    = center ?? (minVal + maxVal) / 2;
  const midPct    = (1 - (midVal - minVal) / span) * 100;
  // The centre is the reference reader of a diverging scale, so it always
  // shows; an end label that would collide with it is dropped instead.
  const showMax   = midPct > 14;
  const showMin   = midPct < 86;
  const gradientId = 'legend-gradient';

  return (
    <div className="flex items-stretch gap-2 my-1.5">
      <svg width={BAR_WIDTH} height={GRADIENT_HEIGHT} className="flex-shrink-0">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            {stops.map((s) => (
              <stop key={s.offset} offset={s.offset} stopColor={s.color} />
            ))}
          </linearGradient>
        </defs>
        <rect x={0} y={0} width={BAR_WIDTH} height={GRADIENT_HEIGHT} fill={`url(#${gradientId})`} rx={2} />
      </svg>
      <div className="relative" style={{ height: GRADIENT_HEIGHT, minWidth: '2.5rem' }}>
        {showMax && (
          <span className="absolute top-0 left-0 -translate-y-1/2 text-[11px] leading-none text-slate-700 tabular-nums whitespace-nowrap">
            {fmt(maxVal)}
          </span>
        )}
        <span
          className={`absolute left-0 -translate-y-1/2 text-[11px] leading-none tabular-nums whitespace-nowrap ${center !== undefined ? 'font-medium text-slate-700' : 'text-slate-500'}`}
          style={{ top: `${midPct}%` }}
        >
          {fmt(midVal)}
        </span>
        {showMin && (
          <span className="absolute bottom-0 left-0 translate-y-1/2 text-[11px] leading-none text-slate-700 tabular-nums whitespace-nowrap">
            {fmt(minVal)}
          </span>
        )}
      </div>
    </div>
  );
}

/** Each party that is largest somewhere, with the number of areas it is largest in. */
function WinnerLegend({ winnerByGeo }: { winnerByGeo: Record<string, string> }) {
  const rows = useMemo(() => {
    const won = new Map<string, number>();
    for (const party of Object.values(winnerByGeo)) { won.set(party, (won.get(party) ?? 0) + 1); }
    return PARTY_CODES.filter(p => won.has(p)).map(p => ({ party: p, areas: won.get(p)! }));
  }, [winnerByGeo]);
  return (
    <div className="grid grid-cols-[auto_1fr_auto] items-center gap-x-2 gap-y-1">
      {rows.map(({ party, areas }) => (
        <React.Fragment key={party}>
          <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: PARTY_COLORS[party] }} />
          <span className="text-[11px] leading-tight text-slate-700 whitespace-nowrap">{PARTY_LABELS[party] ?? party}</span>
          <span className="text-[11px] leading-tight text-slate-500 tabular-nums text-right">{formatNumber(areas)}</span>
        </React.Fragment>
      ))}
    </div>
  );
}

export const MapLegend: React.FC<MapLegendProps> = ({ data, legend, level, year }) => {
  const has = useMemo(() => {
    if (data?.kind === 'election') { const won = data.winnerByGeo; return (code: string) => code in won; }
    if (data?.kind === 'scalar')   { const values = data.values;   return (code: string) => Number.isFinite(values[code]); }
    return () => true;
  }, [data]);
  const missing = useMissingCount(level, has);

  const extent = useMemo((): [number, number] | null => {
    if (data?.kind !== 'scalar') { return null; }
    let lo = Infinity, hi = -Infinity;
    for (const v of Object.values(data.values)) {
      if (Number.isFinite(v)) { if (v < lo) { lo = v; } if (v > hi) { hi = v; } }
    }
    return lo <= hi ? [lo, hi] : null;
  }, [data]);

  if (!data) { return <EmptyLegend />; }

  // ── Election, largest party: one swatch a party ────────────────────────────
  if (data.kind === 'election') {
    return (
      <div className="flex flex-col gap-2 w-max">
        <LegendTitle label={data.label} detail={['Största parti, antal områden', year]} />
        <WinnerLegend winnerByGeo={data.winnerByGeo} />
        <NoDataRow count={missing} size={10} />
      </div>
    );
  }

  if (!legend) { return <EmptyLegend />; }

  return (
    <div className="flex flex-col gap-2.5 w-max max-w-[13rem]">
      <LegendTitle label={data.label} detail={[data.unit, year]} />
      {legend.kind === 'classes' && extent
        ? <ClassedLegend breaks={legend.breaks} colors={legend.colors} extent={extent} />
        : legend.kind === 'gradient'
          ? <GradientLegend domain={legend.domain} center={legend.center} scale={legend.scale} />
          : null}
      <NoDataRow count={missing} />
    </div>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import type { AdminLevel, DatasetResult } from '@/datasets/types';
import type { ColorLegendSpec } from '@/hooks/useDatasetFetch';
import { PARTY_CODES, PARTY_COLORS, PARTY_LABELS } from '@/datasets/parties';
import { SectionLabel } from '@/components/ui/SectionLabel';
import { axisFormat, formatNumber } from '@/utils/format';
import { loadExtents } from './featureExtents';
import { isMapLevel } from './mapLevels';
import { FILTERED_OUT, NO_DATA } from './mapColors';

interface MapLegendProps {
  data:   DatasetResult | null;
  legend: ColorLegendSpec | null;
  level:  AdminLevel;
  /** The year the colours are of; none for a dataset without years. */
  year?:  number | null;
  /** An urval is on: the areas outside it are greyed out, and the legend says so. */
  narrowed?: boolean;
}

const STEP_HEIGHT     = 18;
const BAR_WIDTH       = 14;
const GRADIENT_HEIGHT = 96;
const STOPS           = 12;

type Format = (value: number) => string;

/** What the colours show, then what qualifies it (unit, year), each part once. */
function LegendTitle({ label, detail }: { label: string; detail: (string | number | null | undefined)[] }) {
  const parts = detail.filter(part => part !== undefined && part !== null && part !== '');
  return (
    <div className="flex flex-col">
      <SectionLabel className="leading-tight whitespace-normal">{label}</SectionLabel>
      {parts.length > 0 && (
        <span className="text-2xs leading-tight text-neutral-500">{parts.join(' · ')}</span>
      )}
    </div>
  );
}

function EmptyLegend() {
  return (
    <div className="flex flex-col items-center justify-center h-full text-neutral-400 text-sm text-center p-4">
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

/** The greys that are not on the scale: outside the urval, and nothing to show. */
function OffScaleRows({ missing, narrowed, size = BAR_WIDTH }: { missing: number; narrowed: boolean; size?: number }) {
  if (missing === 0 && !narrowed) { return null; }
  const row = (color: string, text: string) => (
    <div className="flex items-center gap-2">
      <span className="rounded-sm flex-shrink-0 ring-1 ring-inset ring-neutral-300/60" style={{ width: size, height: size, backgroundColor: color }} />
      <span className="text-2xs text-neutral-500">{text}</span>
    </div>
  );
  return (
    <div className="flex flex-col gap-1">
      {narrowed && row(FILTERED_OUT, 'Utanför urvalet')}
      {missing > 0 && row(NO_DATA, 'Ingen data')}
    </div>
  );
}

/**
 * The classes as one stepped bar, highest on top, with each boundary labelled once
 * where two classes meet and the data's extremes at the ends.
 */
function ClassedLegend({ breaks, colors, extent, fmt }: { breaks: number[]; colors: string[]; extent: [number, number]; fmt: Format }) {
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
              className={`absolute left-0 text-2xs leading-none tabular-nums whitespace-nowrap ${end ? 'text-neutral-500' : 'text-neutral-700'}`}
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

const TICK       = 4;    // the centre's mark, out from the bar
const LABEL_ROOM = 12;   // between the centre's label and the nearer end's

/**
 * Continuous bar for diverging and per-party scales, with both ends and the centre
 * labelled. A tick marks where on the bar the centre is; its label keeps clear of an
 * end label it would run into, and the tick then leans to it, so a scale with its
 * centre near one end still shows that end's value.
 */
function GradientLegend({ domain, center, scale, fmt }: {
  domain: [number, number];
  center?: number;
  scale:  (value: number) => string;
  fmt:    Format;
}) {
  const [minVal, maxVal] = domain;
  const stops = Array.from({ length: STOPS }, (_, i) => {
    const t     = i / (STOPS - 1);
    const value = maxVal - t * (maxVal - minVal);
    return { offset: `${t * 100}%`, color: scale(value) };
  });

  const span   = maxVal - minVal || 1;
  const midVal = center ?? (minVal + maxVal) / 2;
  const midY   = Math.max(0, Math.min(1, 1 - (midVal - minVal) / span)) * GRADIENT_HEIGHT;
  const labelY = Math.max(LABEL_ROOM, Math.min(GRADIENT_HEIGHT - LABEL_ROOM, midY));
  const gradientId = 'legend-gradient';
  const end = 'absolute left-0 text-2xs leading-none text-neutral-500 tabular-nums whitespace-nowrap';

  return (
    <div className="flex items-stretch gap-1 my-1.5">
      <svg width={BAR_WIDTH + TICK} height={GRADIENT_HEIGHT} className="flex-shrink-0 overflow-visible">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            {stops.map((s) => (
              <stop key={s.offset} offset={s.offset} stopColor={s.color} />
            ))}
          </linearGradient>
        </defs>
        <rect x={0} y={0} width={BAR_WIDTH} height={GRADIENT_HEIGHT} fill={`url(#${gradientId})`} rx={2} />
        {/* From the centre's place on the bar to its label, which may have moved. */}
        <line x1={BAR_WIDTH} x2={BAR_WIDTH + TICK} y1={midY} y2={labelY} stroke="currentColor" strokeWidth={1} className="text-neutral-500" />
      </svg>
      <div className="relative" style={{ height: GRADIENT_HEIGHT, minWidth: '2.5rem' }}>
        <span className={`${end} top-0 -translate-y-1/2`}>{fmt(maxVal)}</span>
        <span
          className="absolute left-0 -translate-y-1/2 text-2xs leading-none font-medium text-neutral-700 tabular-nums whitespace-nowrap"
          style={{ top: labelY }}
        >
          {fmt(midVal)}
        </span>
        <span className={`${end} bottom-0 translate-y-1/2`}>{fmt(minVal)}</span>
      </div>
    </div>
  );
}

/** Each party that is largest somewhere, with the number of areas it is largest in. */
function WinnerLegend({ winnerByGeo }: { winnerByGeo: Record<string, string> }) {
  const rows = useMemo(() => {
    const won = new Map<string, number>();
    for (const party of Object.values(winnerByGeo)) { won.set(party, (won.get(party) ?? 0) + 1); }
    // Most areas first; the parties' own order settles a tie.
    return PARTY_CODES.filter(p => won.has(p)).map(p => ({ party: p, areas: won.get(p)! }))
      .sort((a, b) => b.areas - a.areas);
  }, [winnerByGeo]);
  return (
    <div className="grid grid-cols-[auto_1fr_auto] items-center gap-x-2 gap-y-1">
      {rows.map(({ party, areas }) => (
        <React.Fragment key={party}>
          <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: PARTY_COLORS[party] }} />
          <span className="text-2xs leading-tight text-neutral-700 whitespace-nowrap">{PARTY_LABELS[party] ?? party}</span>
          <span className="text-2xs leading-tight text-neutral-500 tabular-nums text-right">{formatNumber(areas)}</span>
        </React.Fragment>
      ))}
    </div>
  );
}

export const MapLegend: React.FC<MapLegendProps> = ({ data, legend, level, year, narrowed = false }) => {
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
      <div className={`flex flex-col gap-2 w-max`}>
        <LegendTitle label={data.label} detail={['Största parti, antal områden', year]} />
        <WinnerLegend winnerByGeo={data.winnerByGeo} />
        <OffScaleRows missing={missing} narrowed={narrowed} size={10} />
      </div>
    );
  }

  if (!legend) { return <EmptyLegend />; }

  // One notation for every number of the legend, from the largest of them.
  const ends = legend.kind === 'gradient' ? legend.domain : extent ?? [0, 0];
  const { unit, tick } = axisFormat(Math.max(Math.abs(ends[0]), Math.abs(ends[1])), data.unit);

  return (
    <div className={`flex flex-col gap-2.5 w-max max-w-[13rem]`}>
      <LegendTitle label={data.label} detail={[unit, year]} />
      {legend.kind === 'classes' && extent
        ? <ClassedLegend breaks={legend.breaks} colors={legend.colors} extent={extent} fmt={tick} />
        : legend.kind === 'gradient'
          ? <GradientLegend domain={legend.domain} center={legend.center} scale={legend.scale} fmt={tick} />
          : null}
      <OffScaleRows missing={missing} narrowed={narrowed} />
    </div>
  );
};

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as SliderPrimitive from '@radix-ui/react-slider';
import type { DatasetDescriptor } from '@/datasets/types';
import { asShares, boundsAt, cutsOf, UPPER_HALF, type Criterion } from '@/datasets/criteria';
import type { CriterionValues } from '@/hooks/useCriteria';
import { Dropdown } from '@/components/ui/Dropdown';
import { formatNumber, parseNumber } from '@/utils/format';

const WIDTH   = 320;
const MARGIN  = 8;
const COLUMNS = 48;
/** Half a slider handle: how far in from the track's ends a handle's centre stops. */
const HANDLE_INSET = 'px-2';
const HANDLE = 'block w-4 h-4 rounded-full bg-background border-2 border-brand-500 shadow-sm hover:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-500/30 transition-colors';

interface Props {
  /** The chip the editor belongs to; it opens under it. */
  anchor:    HTMLElement;
  criterion: Criterion;
  /** The dataset's values at this level, once they are in. */
  values:    CriterionValues | undefined;
  /** The datasets the criterion can be on: its own and those no other criterion has. */
  datasets:  DatasetDescriptor[];
  onChange:  (criterion: Criterion) => void;
  onClose:   () => void;
}

/** A Radix Select's list is open somewhere: its clicks and its Escape are its own. */
const selectIsOpen = () => document.querySelector('[role="listbox"]') !== null;

/**
 * One criterion, opened from its chip: which dataset, and the range. The areas stand
 * in a row from the lowest value to the highest, so a handle's place is the share of
 * the areas it cuts off and the handles never bunch up where the values do. The range
 * can also be typed.
 */
export function CriterionEditor({ anchor, criterion, values, datasets, onChange, onClose }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);

  // Under the chip, inside the window. Fixed and in a portal: the row sits in a column that clips.
  useLayoutEffect(() => {
    const place = () => {
      const rect  = anchor.getBoundingClientRect();
      const width = Math.min(WIDTH, window.innerWidth - 2 * MARGIN);
      setPosition({ left: Math.max(MARGIN, Math.min(rect.left, window.innerWidth - width - MARGIN)), top: rect.bottom + 6 });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [anchor]);

  // A click anywhere else closes it and still does what it was for (another chip, the
  // map). Escape closes it and nothing else: the page's own Escape goes up a level.
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (panel.current?.contains(target) || anchor.contains(target) || selectIsOpen()) { return; }
      onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || selectIsOpen()) { return; }
      e.stopPropagation();
      onClose();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [anchor, onClose]);

  const descriptor = datasets.find(d => d.id === criterion.datasetId);
  const sorted     = values?.sorted;

  const changeDataset = (id: string) => {
    // The same share of the areas, in the new dataset's values.
    const carried = sorted && sorted.length > 0 ? asShares(criterion, sorted) : { ...criterion, min: null, max: null, place: criterion.place ?? UPPER_HALF };
    onChange({ ...carried, datasetId: id });
  };

  const setBounds = (bounds: Pick<Criterion, 'min' | 'max'>) => {
    if (bounds.min === criterion.min && bounds.max === criterion.max) { return; }
    onChange({ datasetId: criterion.datasetId, ...bounds });
  };

  if (!position) { return null; }

  return createPortal(
    <div
      ref={panel}
      role="dialog"
      aria-label={`Villkor för ${descriptor?.label ?? 'urvalet'}`}
      className="fixed z-40 bg-background rounded-xl shadow-xl border border-neutral-200 p-3 flex flex-col gap-3"
      style={{ left: position.left, top: position.top, width: Math.min(WIDTH, window.innerWidth - 2 * MARGIN) }}
    >
      <Dropdown
        inputSize="sm"
        value={criterion.datasetId}
        onChange={changeDataset}
        options={datasets.map(d => ({ value: d.id, label: d.label }))}
      />

      {!sorted ? (
        <p className="h-[5.75rem] flex items-center justify-center text-xs text-neutral-400">Hämtar värden …</p>
      ) : sorted.length === 0 ? (
        <p className="h-[5.75rem] flex items-center justify-center text-xs text-neutral-400 text-center">Inga värden på den här nivån.</p>
      ) : (
        <Range criterion={criterion} sorted={sorted} unit={values.unit} onBounds={setBounds} />
      )}
    </div>,
    document.body,
  );
}

// ── The range: the areas in order, two handles, two fields ─────────────────────

interface RangeProps {
  criterion: Criterion;
  sorted:    number[];
  unit:      string;
  onBounds:  (bounds: Pick<Criterion, 'min' | 'max'>) => void;
}

function Range({ criterion, sorted, unit, onBounds }: RangeProps) {
  const n = sorted.length;
  const [from, to] = cutsOf(criterion, sorted);

  // The areas from lowest to highest, a column for every few of them, as tall as their value.
  const columns = useMemo(() => {
    const count  = Math.min(n, COLUMNS);
    const height = profileScale(sorted);
    return Array.from({ length: count }, (_, i) => {
      const index = Math.min(n - 1, Math.floor(((i + 0.5) * n) / count));
      return { index, height: 6 + 94 * height(sorted[index]) };
    });
  }, [sorted, n]);

  const commit = (min: number | null, max: number | null) => {
    // Typed the wrong way round: the reader meant the range between the two.
    onBounds(min !== null && max !== null && min > max ? { min: max, max: min } : { min, max });
  };

  return (
    <div className="flex flex-col gap-2.5">
      <div>
        <div className={`h-12 flex items-end gap-px ${HANDLE_INSET}`} aria-hidden>
          {columns.map(({ index, height }) => (
            <span
              key={index}
              className={`flex-1 rounded-t-[1px] ${index >= from && index < to ? 'bg-brand-500' : 'bg-neutral-200'}`}
              style={{ height: `${height}%` }}
            />
          ))}
        </div>
        <SliderPrimitive.Root
          min={0}
          max={n}
          step={1}
          minStepsBetweenThumbs={1}
          value={[from, Math.max(to, Math.min(n, from + 1))]}
          onValueChange={([a, b]) => onBounds(boundsAt(sorted, a, b))}
          className="relative flex items-center select-none touch-none w-full h-4 -mt-1.5"
        >
          <SliderPrimitive.Track className="relative grow rounded-full h-1 bg-neutral-200">
            <SliderPrimitive.Range className="absolute rounded-full h-full bg-brand-500" />
          </SliderPrimitive.Track>
          <SliderPrimitive.Thumb aria-label="Lägsta värde" aria-valuetext={criterion.min === null ? 'lägsta' : formatNumber(criterion.min)} className={HANDLE} />
          <SliderPrimitive.Thumb aria-label="Högsta värde" aria-valuetext={criterion.max === null ? 'högsta' : formatNumber(criterion.max)} className={HANDLE} />
        </SliderPrimitive.Root>
        <div className={`flex justify-between mt-1 text-2xs text-neutral-400 tabular-nums ${HANDLE_INSET}`}>
          <span>{formatNumber(sorted[0])}</span>
          <span>{formatNumber(sorted[n - 1])}</span>
        </div>
      </div>

      <div className="flex items-center gap-2 text-xs text-neutral-500">
        <BoundField label="Från" value={criterion.min} placeholder="lägsta" onCommit={min => commit(min, criterion.max)} />
        <BoundField label="till" value={criterion.max} placeholder="högsta" onCommit={max => commit(criterion.min, max)} />
        {unit && <span className="truncate" title={unit}>{unit}</span>}
      </div>
    </div>
  );
}

const TAIL = 0.15;

/**
 * A value's height in the row of areas, 0–1. Straight from lowest to highest, unless a
 * few values lie so far out that the rest would be a flat line (Stockholm among the
 * municipalities): then the outermost twentieth at that end shares the last 15 % of
 * the height, and the other areas get the room to show how they differ.
 */
function profileScale(sorted: number[]): (v: number) => number {
  const n = sorted.length;
  const min = sorted[0], max = sorted[n - 1];
  if (max === min) { return () => 1; }
  const p5 = sorted[Math.floor(0.05 * (n - 1))], p95 = sorted[Math.ceil(0.95 * (n - 1))];
  const longLow  = (max - p5) < (max - min) / 2;
  const longHigh = (p95 - min) < (max - min) / 2;
  const [lo, loAt] = longLow  ? [p5, TAIL]      : [min, 0];
  const [hi, hiAt] = longHigh ? [p95, 1 - TAIL] : [max, 1];
  return v =>
    v < lo ? loAt * ((v - min) / (lo - min))
    : v > hi ? hiAt + (1 - hiAt) * ((v - hi) / (max - hi))
    : loAt + (hiAt - loAt) * ((v - lo) / (hi - lo || 1));
}

interface BoundFieldProps {
  label:       string;
  value:       number | null;
  placeholder: string;
  onCommit:    (value: number | null) => void;
}

/** A bound as a number to type. It applies on Enter or on leaving the field; emptied, the side is open. */
function BoundField({ label, value, placeholder, onCommit }: BoundFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);

  const apply = () => {
    if (draft === null) { return; }
    const parsed = parseNumber(draft);
    setDraft(null);
    if (parsed === null || !Number.isNaN(parsed)) { onCommit(parsed); }
  };

  return (
    <label className="flex items-center gap-1.5 min-w-0">
      <span className="flex-shrink-0">{label}</span>
      <input
        type="text"
        inputMode="decimal"
        value={draft ?? (value === null ? '' : formatNumber(value))}
        placeholder={placeholder}
        onFocus={e => e.target.select()}
        onChange={e => setDraft(e.target.value)}
        onBlur={apply}
        onKeyDown={e => { if (e.key === 'Enter') { apply(); } }}
        className="w-20 min-w-0 bg-background border border-neutral-300 rounded-lg px-2 py-1 text-xs text-right tabular-nums text-neutral-700 placeholder:text-neutral-400 outline-none transition-colors hover:border-neutral-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
      />
    </label>
  );
}

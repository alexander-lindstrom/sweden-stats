import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { AdminLevel, DatasetDescriptor } from '@/datasets/types';
import { describeRange, type Criterion } from '@/datasets/criteria';
import type { CriteriaResult } from '@/hooks/useCriteria';
import { Button } from '@/components/ui/button';
import { SectionLabel } from '@/components/ui/SectionLabel';
import { formatNumber } from '@/utils/format';
import { CriterionEditor } from './CriterionEditor';

export interface UrvalControls {
  level:     AdminLevel;
  criteria:  Criterion[];
  /** The datasets a criterion can be on at this level. */
  datasets:  DatasetDescriptor[];
  onChange:  (criteria: Criterion[]) => void;
  /** A new criterion, opened for editing. */
  onAdd:     () => void;
  /** The dataset of the criterion being edited. */
  editing:   string | null;
  onEditing: (datasetId: string | null) => void;
}

interface Props extends UrvalControls {
  result: CriteriaResult;
}

/**
 * Urval: the ranges the areas are narrowed by, one chip each, and how many areas are
 * left. The row is there while the urval is on, in every view it applies to, so what
 * the map greys out is always explained on the page. A chip opens its range.
 */
export function UrvalRow({ level, criteria, datasets, onChange, onAdd, editing, onEditing, result }: Props) {
  const used = new Set(criteria.map(c => c.datasetId));
  const { matching } = result;

  return (
    // The chips wrap in their own column, so the count keeps its place at the row's end
    // (on a phone it goes under them).
    <div className="flex flex-wrap items-start gap-x-3 gap-y-1 px-4 py-2 border-b border-neutral-100 bg-neutral-50 flex-shrink-0">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 basis-full sm:basis-0 flex-1 min-w-0">
      <SectionLabel className="whitespace-nowrap mr-1">Urval</SectionLabel>

      {criteria.map((criterion, index) => {
        const descriptor = datasets.find(d => d.id === criterion.datasetId);
        if (!descriptor) { return null; }
        return (
          <Chip
            key={criterion.datasetId}
            criterion={criterion}
            label={descriptor.label}
            result={result}
            // Its own dataset, and those no other criterion is on.
            datasets={datasets.filter(d => d.id === criterion.datasetId || !used.has(d.id))}
            open={editing === criterion.datasetId}
            onOpen={open => onEditing(open ? criterion.datasetId : null)}
            onChange={next => {
              onChange(criteria.map((c, i) => (i === index ? next : c)));
              if (next.datasetId !== criterion.datasetId) { onEditing(next.datasetId); }
            }}
            onRemove={() => {
              onChange(criteria.filter((_, i) => i !== index));
              if (editing === criterion.datasetId) { onEditing(null); }
            }}
          />
        );
      })}

      {datasets.some(d => !used.has(d.id)) && (
        <Button variant="ghost" size="sm" onClick={onAdd} className="gap-1 px-2">
          <Plus className="w-3.5 h-3.5" />
          Villkor
        </Button>
      )}

      </div>

      <span className="ml-auto h-7 flex items-center gap-1 text-xs text-neutral-500 tabular-nums whitespace-nowrap" role="status">
        {matching
          ? <><span className="font-semibold text-neutral-700">{formatNumber(matching.areas.size)}</span> av {formatNumber(matching.total)} {AREAS[level]}</>
          : result.loading ? 'Hämtar …' : `Alla ${AREAS[level]}`}
      </span>
    </div>
  );
}

/** What the level's areas are called, many of them. */
const AREAS: Record<AdminLevel, string> = {
  Country:      'områden',
  Region:       'län',
  Municipality: 'kommuner',
  RegSO:        'områden',
  DeSO:         'områden',
};

/** In a view's place when no area is inside every range. */
export function EmptyUrval() {
  return (
    <div className="flex items-center justify-center h-full min-h-[12rem] px-6 text-neutral-400 text-sm text-center">
      Inga områden ligger inom alla villkor i urvalet.
    </div>
  );
}

interface ChipProps {
  criterion: Criterion;
  label:     string;
  result:    CriteriaResult;
  datasets:  DatasetDescriptor[];
  open:      boolean;
  onOpen:    (open: boolean) => void;
  onChange:  (criterion: Criterion) => void;
  onRemove:  () => void;
}

/** A criterion in the row: what it says, a click to change it, a cross to drop it. */
function Chip({ criterion, label, result, datasets, open, onOpen, onChange, onRemove }: ChipProps) {
  const [element, setElement] = useState<HTMLSpanElement | null>(null);
  const values = result.values[criterion.datasetId];

  return (
    <>
      <span
        ref={setElement}
        className={[
          'inline-flex items-center h-7 rounded-lg border bg-background transition-colors',
          open ? 'border-brand-500 ring-2 ring-brand-500/20' : 'border-neutral-300 hover:border-neutral-400',
        ].join(' ')}
      >
        <Button
          variant="ghost" size="sm"
          onClick={() => onOpen(!open)}
          aria-expanded={open}
          aria-haspopup="dialog"
          className="h-full gap-1.5 pl-2.5 pr-1 rounded-r-none text-neutral-700 hover:bg-transparent"
        >
          <span className="max-w-[11rem] truncate">{label}</span>
          <span className="tabular-nums font-semibold text-brand-600">{describeRange(criterion, values?.unit)}</span>
        </Button>
        <Button
          variant="ghost" size="icon-sm"
          onClick={onRemove}
          aria-label={`Ta bort villkoret ${label}`}
          title="Ta bort villkoret"
          className="h-full w-6 rounded-l-none text-neutral-400 hover:bg-transparent hover:text-danger-400"
        >
          <X className="w-3.5 h-3.5" />
        </Button>
      </span>
      {open && element && (
        <CriterionEditor
          anchor={element}
          criterion={criterion}
          values={values}
          datasets={datasets}
          onChange={onChange}
          onClose={() => onOpen(false)}
        />
      )}
    </>
  );
}

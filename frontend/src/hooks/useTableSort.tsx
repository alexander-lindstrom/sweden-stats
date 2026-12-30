import { useState } from 'react';

type SortDir = 'asc' | 'desc';

/**
 * Manages sort key + direction state for a table.
 * Convention: 'name' columns default to ascending; all others default to descending.
 */
export function useTableSort<K extends string>(defaultKey: K, defaultDir: SortDir = 'desc') {
  const [sortKey, setSortKey] = useState<K>(defaultKey);
  const [sortDir, setSortDir] = useState<SortDir>(defaultDir);

  const handleSort = (key: K) => {
    if (key === sortKey) {
      setSortDir(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'name' ? 'asc' : 'desc');
    }
  };

  return { sortKey, sortDir, handleSort };
}

/** Consistent row className for all data tables. */
export function tableRowClass(isSelected: boolean, clickable: boolean): string {
  return [
    'border-b border-neutral-100 transition-colors',
    clickable ? 'cursor-pointer' : '',
    isSelected
      ? 'bg-brand-50 shadow-[inset_3px_0_0_rgb(var(--brand-800))]'
      : 'hover:bg-neutral-100',
  ].join(' ');
}

/**
 * For a row's `onMouseDown`: shift-click compares, and the browser would otherwise
 * select all the text between the last click and this one.
 */
export function keepShiftClickFromSelecting(event: { shiftKey: boolean; preventDefault: () => void }): void {
  if (event.shiftKey) { event.preventDefault(); }
}

/** Consistent sortable column header className. */
export const TH = 'py-2 font-medium text-neutral-500 text-xs uppercase tracking-wide cursor-pointer select-none hover:text-neutral-700 whitespace-nowrap';

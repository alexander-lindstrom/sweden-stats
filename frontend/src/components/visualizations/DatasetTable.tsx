import React, { useEffect, useMemo, useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ScalarDatasetResult } from '@/datasets/types';
import { stripLanSuffix } from '@/utils/labelFormatting';
import { useTableSort, tableRowClass, keepShiftClickFromSelecting, TH } from '@/hooks/useTableSort';
import { SortIndicator } from '@/components/ui/SortIndicator';
import { autoDecimals, formatNumber } from '@/utils/format';

interface DatasetTableProps {
  data: ScalarDatasetResult;
  /** The year the figures are of, stated in the value column's heading. */
  year?: number | null;
  selectedFeature?: { code: string; label: string } | null;
  onFeatureSelect?: (f: { code: string; label: string } | null) => void;
  comparisonFeature?: { code: string; label: string } | null;
  onComparisonSelect?: (f: { code: string; label: string } | null) => void;
  /** Urval: when set, only these areas are listed. */
  matchingAreas?: Set<string> | null;
}

type SortKey = 'name' | 'value' | 'parent';

const ROW_HEIGHT = 36;

function median(sortedAsc: number[]): number | null {
  const n = sortedAsc.length;
  if (n === 0) { return null; }
  return n % 2 === 1 ? sortedAsc[(n - 1) / 2] : (sortedAsc[n / 2 - 1] + sortedAsc[n / 2]) / 2;
}

export const DatasetTable: React.FC<DatasetTableProps> = ({ data, year, selectedFeature, onFeatureSelect, comparisonFeature, onComparisonSelect, matchingAreas }) => {
  const { sortKey, sortDir, handleSort } = useTableSort<SortKey>('value', 'desc');
  const parentRef = useRef<HTMLDivElement>(null);

  // RegSO/DeSO results carry municipality names; their codes start with the municipality code.
  const hasParent = !!data.parentLabels && Object.keys(data.parentLabels).length > 0;

  const rows = useMemo(() => {
    const list = Object.entries(data.values).map(([code, value]) => ({
      code,
      name:   stripLanSuffix(data.labels[code] ?? code),
      parent: hasParent ? (data.parentLabels?.[code.slice(0, 4)] ?? '') : '',
      value,
      rank:   0,
    }));
    // Rank by value (1 = highest) regardless of how the table is sorted.
    [...list].sort((a, b) => b.value - a.value).forEach((r, i) => { r.rank = i + 1; });
    return list;
  }, [data, hasParent]);

  // An urval lists its areas only. Their rank stays the one among all areas.
  const listed = useMemo(
    () => (matchingAreas ? rows.filter(r => matchingAreas.has(r.code)) : rows),
    [rows, matchingAreas],
  );

  const summary = useMemo(() => {
    const finite = (list: typeof rows) => list.map(r => r.value).filter(Number.isFinite);
    const vals   = finite(listed).sort((a, b) => a - b);
    // One number of decimals for the column, so its figures align on the decimal sign.
    const decimals = finite(rows).reduce((d, v) => Math.max(d, autoDecimals(v)), 0);
    return { count: vals.length, total: finite(rows).length, median: median(vals), decimals };
  }, [rows, listed]);

  const sorted = useMemo(() => [...listed].sort((a, b) => {
    const dir = sortDir === 'asc' ? 1 : -1;
    if (sortKey === 'name')   { return dir * a.name.localeCompare(b.name, 'sv'); }
    if (sortKey === 'parent') { return dir * a.parent.localeCompare(b.parent, 'sv') || a.name.localeCompare(b.name, 'sv'); }
    return dir * (a.value - b.value);
  }), [listed, sortKey, sortDir]);

  const rowVirtualizer = useVirtualizer({
    count: sorted.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 10,
  });

  const selectedIdx    = useMemo(
    () => sorted.findIndex(r => r.code === selectedFeature?.code),
    [sorted, selectedFeature?.code],
  );
  const selectedIdxRef = useRef(selectedIdx);
  selectedIdxRef.current = selectedIdx;

  // Scroll only when the selected code changes, not when a sort reorders the table.
  const selectedCode = selectedFeature?.code ?? null;
  useEffect(() => {
    if (selectedCode !== null && selectedIdxRef.current >= 0) {
      rowVirtualizer.scrollToIndex(selectedIdxRef.current, { align: 'auto' });
    }
  }, [selectedCode, rowVirtualizer]);

  const virtualItems = rowVirtualizer.getVirtualItems();
  const paddingTop    = virtualItems.length > 0 ? virtualItems[0].start                              : 0;
  const paddingBottom = virtualItems.length > 0 ? rowVirtualizer.getTotalSize() - virtualItems[virtualItems.length - 1].end : 0;
  const colCount      = hasParent ? 4 : 3;

  return (
    <div ref={parentRef} className="w-full h-full overflow-auto">
      {/* No wider than a name and its value can be read across. */}
      <table className="w-full max-w-3xl text-sm border-collapse">
        <thead className="sticky top-0 bg-background z-10">
          <tr className="border-b border-neutral-200">
            <th className="w-12 text-right pr-4 py-2 font-medium text-neutral-500 text-xs uppercase tracking-wide" title="Placering efter värde">
              Rang
            </th>
            <th className={`text-left ${TH}`} onClick={() => handleSort('name')}>
              Namn <SortIndicator active={sortKey === 'name'} dir={sortDir} />
            </th>
            {hasParent && (
              <th className={`text-left ${TH}`} onClick={() => handleSort('parent')}>
                Kommun <SortIndicator active={sortKey === 'parent'} dir={sortDir} />
              </th>
            )}
            <th className={`text-right pr-4 ${TH}`} onClick={() => handleSort('value')}>
              {data.label}{typeof year === 'number' && ` ${year}`}
              {data.unit && <span className="normal-case tracking-normal text-neutral-400 ml-1">({data.unit})</span>}
              {' '}<SortIndicator active={sortKey === 'value'} dir={sortDir} />
            </th>
          </tr>
        </thead>
        <tbody>
          {paddingTop > 0 && <tr><td style={{ height: paddingTop }} /></tr>}
          {virtualItems.map(virtualRow => {
            const row = sorted[virtualRow.index];
            const isSelected   = row.code === selectedFeature?.code;
            const isComparison = row.code === comparisonFeature?.code;
            return (
              <tr
                key={row.code}
                onMouseDown={keepShiftClickFromSelecting}
                onClick={(e) => {
                  if (e.shiftKey) {
                    onComparisonSelect?.(isComparison ? null : { code: row.code, label: row.name });
                  } else {
                    onFeatureSelect?.(isSelected ? null : { code: row.code, label: row.name });
                  }
                }}
                className={[
                  tableRowClass(isSelected, !!(onFeatureSelect || onComparisonSelect)),
                  isComparison ? '!bg-compare-50' : '',
                ].join(' ')}
              >
                <td className="text-right pr-4 py-2 text-neutral-400 tabular-nums text-xs">{row.rank}</td>
                <td className="py-2 text-neutral-800">{row.name}</td>
                {hasParent && <td className="py-2 text-neutral-500">{row.parent}</td>}
                <td className="text-right pr-4 py-2 text-neutral-700 tabular-nums">
                  {Number.isFinite(row.value) ? formatNumber(row.value, summary.decimals, true) : '—'}
                </td>
              </tr>
            );
          })}
          {paddingBottom > 0 && <tr><td style={{ height: paddingBottom }} /></tr>}
        </tbody>
        <tfoot className="sticky bottom-0 bg-background z-10">
          <tr className="border-t border-neutral-200">
            <td colSpan={colCount} className="py-2 pr-4 text-right text-xs text-neutral-500 tabular-nums">
              {matchingAreas ? `${formatNumber(summary.count)} av ${formatNumber(summary.total)} områden` : `${formatNumber(summary.count)} områden`}
              {summary.median !== null && (
                <> · median <span className="text-neutral-700">{formatNumber(summary.median)}{data.unit ? ` ${data.unit}` : ''}</span></>
              )}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
};

import { PARTY_CODES, PARTY_COLORS, PARTY_FALLBACK, PARTY_LABELS } from '@/datasets/parties';
import { DonutChart } from './DonutChart';

export interface ElectionDonutProps {
  votes: Record<string, number>;
  size?:  number;
  topN?:  number;
}

/** One area's election result as a small ring and a list, largest party first. */
export function ElectionDonut({ votes, size = 48, topN }: ElectionDonutProps) {
  const items = PARTY_CODES
    .map(p => ({
      code:  p,
      label: PARTY_LABELS[p] ?? p,
      value: votes[p] ?? 0,
      color: PARTY_COLORS[p] ?? PARTY_FALLBACK,
    }))
    .filter(d => d.value > 0)
    .sort((a, b) => b.value - a.value);

  return (
    <DonutChart
      items={items}
      size={size}
      topN={topN}
      valueIsShare
      holeRatio={0.5}
    />
  );
}

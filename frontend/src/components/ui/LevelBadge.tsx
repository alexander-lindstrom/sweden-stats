import { LEVEL_BADGE, LEVEL_LABELS } from '@/datasets/adminLevels';
import type { AdminLevel } from '@/datasets/types';
import { cn } from '@/lib/utils';

/** The level's name on its colour: says which level an area, or a dataset, belongs to. */
export function LevelBadge({ level, className }: { level: AdminLevel; className?: string }) {
  return (
    <span className={cn('inline-block text-2xs font-semibold px-2 py-0.5 rounded-full flex-shrink-0', LEVEL_BADGE[level], className)}>
      {LEVEL_LABELS[level]}
    </span>
  );
}

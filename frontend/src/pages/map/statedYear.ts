import type { DatasetDescriptor } from '@/datasets/types';

/**
 * The year a view states beside a result: the year the result is of. None for a
 * dataset without years (KPI, gymnasiebetyg), whose result is of no one year even
 * though a year was handed to its fetch.
 */
export function statedYear(descriptor: DatasetDescriptor | null, resultYear: number | null): number | null {
  return descriptor && descriptor.availableYears.length > 0 ? resultYear : null;
}

import type { AdminLevel, DatasetDescriptor } from './types';

/** Every year from `first` to `last`. */
export function yearRange(first: number, last: number): number[] {
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}

/** The years a dataset offers at a level. */
export function yearsAt(descriptor: DatasetDescriptor, level?: AdminLevel): number[] {
  return (level && descriptor.yearsByLevel?.[level]) ?? descriptor.availableYears;
}

/** `year` if it is on offer, otherwise the nearest that is: the later of two equally near. */
export function nearestYear(years: number[], year: number): number {
  if (years.length === 0 || years.includes(year)) { return year; }
  return years.reduce((prev, curr) => Math.abs(curr - year) <= Math.abs(prev - year) ? curr : prev);
}

/** The year a dataset is fetched for at a level when `year` is asked for. */
export function yearFor(descriptor: DatasetDescriptor, level: AdminLevel, year: number): number {
  return nearestYear(yearsAt(descriptor, level), year);
}

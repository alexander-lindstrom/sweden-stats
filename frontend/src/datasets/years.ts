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

/**
 * The year in use when the reader's wish is `wish`: the nearest year on offer, or the
 * latest when there is no wish. A dataset with no years at all has no year in use; what
 * comes back then (the wish, or this calendar year) is only something to hand to a fetch
 * that does not read it.
 */
export function yearInUse(years: number[], wish: number | null): number {
  if (years.length === 0) { return wish ?? new Date().getFullYear(); }
  return wish === null ? years[years.length - 1] : nearestYear(years, wish);
}

/** The years on either side of `year` among those on offer: what one step on the year control asks for. */
export function yearsBeside(years: number[], year: number): number[] {
  const at = years.indexOf(year);
  if (at < 0) { return []; }
  return [years[at - 1], years[at + 1]].filter((y): y is number => y !== undefined);
}

/** The year a dataset is fetched for at a level when `year` is asked for. */
export function yearFor(descriptor: DatasetDescriptor, level: AdminLevel, year: number): number {
  return nearestYear(yearsAt(descriptor, level), year);
}

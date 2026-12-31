/**
 * Single sv-SE number formatting entry point.
 *
 * Every number that reaches the screen — React text, D3 axis ticks, legends,
 * tooltips — should go through here so the app never mixes en-US output
 * ("200,000", "10.6M") with sv-SE output ("2 473 307", "349,6").
 */

const LOCALE = 'sv-SE';
const cache  = new Map<string, Intl.NumberFormat>();

function nf(options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = JSON.stringify(options);
  let f = cache.get(key);
  if (!f) {
    f = new Intl.NumberFormat(LOCALE, options);
    cache.set(key, f);
  }
  return f;
}

/** Decimal places that keep a value readable without false precision. */
export function autoDecimals(v: number): number {
  const a = Math.abs(v);
  if (Number.isInteger(v) || a >= 1000) { return 0; }
  if (a >= 1) { return 1; }
  return 2;
}

/**
 * Full number with sv-SE grouping: 2 473 307 · 349,6 · 0,85. With `fixed`, every
 * value keeps `decimals` places (7,0 beside 37,9), for figures set in a column.
 */
export function formatNumber(v: number, decimals: number = autoDecimals(v), fixed = false): string {
  return nf({ minimumFractionDigits: fixed ? decimals : 0, maximumFractionDigits: decimals }).format(v);
}

/**
 * A number as a reader types it, the sv-SE way or not: "16 306" · "18,5" · "−2.5".
 * Null for an empty field, NaN for what is not a number.
 */
export function parseNumber(text: string): number | null {
  const plain = text.replace(/[\s\u00a0\u202f]/g, '').replace('−', '-').replace(',', '.');
  if (plain === '') { return null; }
  return /^-?(\d+\.?\d*|\.\d+)$/.test(plain) ? Number(plain) : NaN;
}

/** Compact number for axis ticks and legends: 2,5 mn · 350 tn · 34,5 */
export function formatCompact(v: number): string {
  if (Math.abs(v) >= 10_000) {
    return nf({ notation: 'compact', maximumFractionDigits: 1 }).format(v);
  }
  return formatNumber(v);
}

/** Value followed by its unit. Large mnkr amounts are promoted to mdkr. */
export function formatWithUnit(v: number, unit: string, compact = false): string {
  if (unit === 'mnkr' && Math.abs(v) >= 1000) {
    return `${formatNumber(v / 1000, Math.abs(v) >= 100_000 ? 0 : 1)} mdkr`;
  }
  const n = compact ? formatCompact(v) : formatNumber(v);
  return unit ? `${n} ${unit}` : n;
}

/**
 * Tick formatter and unit for an axis, a legend or any other set of numbers read
 * together, whose largest absolute value is `max`. One notation for the whole set:
 * if it reaches ten thousand every number is compact (2,2 tn · 10 tn · 1 mn), never
 * "5 000" beside "10 tn". An mnkr axis that reaches a billion is shown in mdkr
 * (20 · 40 · 60), as `formatWithUnit` does for single values.
 */
export function axisFormat(max: number, unit: string = ''): { unit: string; divisor: number; tick: (v: number, decimals?: number) => string } {
  // `decimals` (from `tickDecimals`, or a list's own count) writes every figure alike: "49,0" under "49,5".
  const plain = (divisor: number) => (v: number, decimals?: number) =>
    (decimals === undefined ? formatNumber(v / divisor) : formatNumber(v / divisor, decimals, true));
  if (unit === 'mnkr' && Math.abs(max) >= 1000) {
    return { unit: 'mdkr', divisor: 1000, tick: plain(1000) };
  }
  if (Math.abs(max) >= 10_000) {
    return { unit, divisor: 1, tick: v => nf({ notation: 'compact', maximumFractionDigits: 1 }).format(v) };
  }
  return { unit, divisor: 1, tick: plain(1) };
}

/** The decimals a set of axis ticks needs for all of them to be written alike (at most three). */
export function tickDecimals(ticks: readonly number[]): number {
  for (let d = 0; d < 3; d++) {
    if (ticks.every(t => Math.abs(t * 10 ** d - Math.round(t * 10 ** d)) < 1e-9)) { return d; }
  }
  return 3;
}

/** Share: 34,5 %. With `fixed`, every share keeps its decimals (7,0 %), for a column. */
export function formatPercent(v: number, decimals = 1, fixed = false): string {
  return `${formatNumber(v, decimals, fixed)} %`;
}

/**
 * The unit of a difference between two values of `unit`. Two percentages differ by
 * percentage points: 35,2 % against 39,9 % is −4,7 procentenheter, not −4,7 %.
 */
export function differenceUnit(unit: string): string {
  return unit === '%' ? 'procentenheter' : unit;
}

/** A count with its noun: 1 område · 1 155 områden. */
export function formatCount(n: number, one: string, many: string): string {
  return `${formatNumber(n)} ${n === 1 ? one : many}`;
}

const monthYear = new Intl.DateTimeFormat(LOCALE, { month: 'short', year: 'numeric' });

/** A month, for a point on a monthly series: sep. 1982 */
export function formatMonthYear(date: Date): string {
  return monthYear.format(date);
}

/** Explicitly signed value for deltas: +1 200 · −3,4 · 0. `fixed` as in `formatNumber`. */
export function formatSigned(v: number, decimals?: number, fixed = false): string {
  const s = formatNumber(Math.abs(v), decimals, fixed);
  return v > 0 ? `+${s}` : v < 0 ? `−${s}` : s;
}

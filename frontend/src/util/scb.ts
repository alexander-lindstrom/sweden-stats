/** SCB's answers are JSON-stat 2.0: the cells in one flat array, row-major over the dimensions in `id`. */

export interface JsonStatCategory {
  index: Record<string, number>;
  label: Record<string, string>;
  unit?: Record<string, { decimals?: number; label?: string; position?: string; }>;
}
export interface JsonStatDimension {
  label: string; category: JsonStatCategory; link?: { describedby?: Array<{ href: string }>; };
}
export interface JsonStatRole { time?: string[]; geo?: string[]; metric?: string[]; }
export interface JsonStat2Response {
  class: "dataset"; version: "2.0"; label?: string;
  source?: string; updated?: string;
  href?: string; id: string[]; size: number[];
  dimension: Record<string, JsonStatDimension>;
  value: (number | null | string)[]; 
  role?: JsonStatRole;
  note?: string[];
}

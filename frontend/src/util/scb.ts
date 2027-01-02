/**
 * The tables of SCB's Statistikdatabasen, PxWebApi v2: `<table>/data` for figures,
 * `<table>/metadata` for a table's variables. At most 30 requests per 10 s and
 * 150,000 cells per answer (`/api/v2/config`).
 */
export const SCB_TABLES = 'https://statistikdatabasen.scb.se/api/v2/tables';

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

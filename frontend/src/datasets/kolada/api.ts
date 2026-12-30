/**
 * Shared helpers for the Kolada KPI API v3.
 *
 * Docs/note from research:
 *  - Base:  https://api.kolada.se/v3
 *  - Data endpoint: GET /data/kpi/{kpi_id}/year/{year}
 *  - Municipality codes in responses are SCB 4-digit codes — no remapping needed
 *  - Region codes in responses are "00XX" (e.g. "0001" for Stockholm).
 *    Strip the leading "00" to get the SCB 2-digit county code used by the map.
 *  - Gender codes: T = total, K = female, M = male
 *  - KPI metadata field municipality_type: "K" = municipality only, "A" = all (K + L regions)
 *  - Some entries use code "0000" (national aggregate) or "G…" prefixed codes
 *    (grouped/aggregated areas) — these are filtered out.
 */

// Requests go through the Vite dev proxy (or Caddy in production) to avoid
// CORS — the Kolada v3 API does not send Access-Control-Allow-Origin headers.
// Vite:  /api/kolada/* → https://api.kolada.se/v3/*  (vite.config.ts)
// Caddy: /api/kolada/* → https://api.kolada.se/v3/*  (Caddyfile)
import { COUNTY_NAMES } from '../adminLevels';
import type { AdminLevel, ScalarDatasetResult } from '../types';

const BASE_URL = '/api/kolada';

// Kolada can stall for minutes on a slow KPI. Give up after this long so the
// user gets an error notice instead of an endless loading bar.
const REQUEST_TIMEOUT_MS = 30_000;

async function koladaFetch(url: string, what: string): Promise<Response> {
  const res = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (!res.ok) { throw new Error(`Kolada ${what} failed: ${res.status}`); }
  return res;
}

// ── Types ─────────────────────────────────────────────────────────────────────

interface KoladaValue {
  gender: 'T' | 'K' | 'M';
  count:  number;
  status: string;
  value:  number | null;
  isdeleted: boolean;
}

interface KoladaEntry {
  kpi:          string;
  municipality: string;
  period:       number;
  values:       KoladaValue[];
}

interface KoladaPage {
  values:       KoladaEntry[];
  count:        number;
  next_url:     string | null;
  previous_url: string | null;
}

interface KoladaMunicipality {
  id:    string;
  title: string;
  type:  'K' | 'L' | string;
}

interface KoladaMunicipalityPage {
  values:       KoladaMunicipality[];
  count:        number;
  next_url:     string | null;
  previous_url: string | null;
}

// ── Municipality label cache ───────────────────────────────────────────────────

let municipalityLabelCache: Promise<Record<string, string>> | null = null;

export function getKoladaMunicipalityLabels(): Promise<Record<string, string>> {
  if (!municipalityLabelCache) {
    municipalityLabelCache = fetchAllMunicipalityLabels();
  }
  return municipalityLabelCache;
}

async function fetchAllMunicipalityLabels(): Promise<Record<string, string>> {
  const labels: Record<string, string> = {};
  let url: string | null = `${BASE_URL}/municipality?per_page=500`;

  while (url) {
    const res = await koladaFetch(url, 'municipality fetch');
    const page: KoladaMunicipalityPage = await res.json();
    for (const m of page.values) {
      if (m.type === 'K') {
        labels[m.id] = m.title;
      }
    }
    url = proxyUrl(page.next_url);
  }

  return labels;
}

// ── Data fetch ────────────────────────────────────────────────────────────────

// Kolada's next_url values are absolute (https://api.kolada.se/v3/...).
// Rewrite them to go through the proxy so the browser never calls Kolada directly.
// Strip any hostname — Kolada may reflect X-Forwarded-Host (e.g. our own domain)
// rather than its own, so we match on the /v3 path prefix only.
function proxyUrl(koladaUrl: string | null): string | null {
  if (!koladaUrl) { return null; }
  return koladaUrl.replace(/^https?:\/\/[^/]+\/v3/, '/api/kolada');
}

// Matches valid 4-digit SCB municipality codes (0114–2584), excluding regions (00XX) and national (0000).
const MUNICIPALITY_CODE_RE = /^(?!00)\d{4}$/;

// Matches Kolada region codes: 00XX where XX is the 2-digit SCB county code.
const REGION_CODE_RE = /^00(0[1-9]|1[0-9]|2[0-5])$/;

// Per-(kpiId, year, variant) promise cache so repeat visits don't re-fetch.
const dataCache = new Map<string, Promise<Record<string, number>>>();

/**
 * Shared pagination loop. `accept` maps a municipality code to a result key,
 * or returns null to skip the entry.
 */
async function fetchKoladaKpiData(
  kpiId: string,
  year: number,
  accept: (code: string) => string | null,
): Promise<Record<string, number>> {
  const result: Record<string, number> = {};
  let url: string | null = `${BASE_URL}/data/kpi/${kpiId}/year/${year}?per_page=1000`;

  while (url) {
    const res = await koladaFetch(url, `data fetch (${kpiId}/${year})`);
    const page: KoladaPage = await res.json();

    for (const entry of page.values) {
      const key = accept(entry.municipality);
      if (key === null) { continue; }
      const total = entry.values.find(v => v.gender === 'T');
      if (total?.value != null) {
        result[key] = total.value;
      }
    }

    url = proxyUrl(page.next_url);
  }

  return result;
}

/**
 * Fetch the total (gender=T) value for every region for a given KPI and year.
 * Returns a map of SCB 2-digit county code → numeric value (e.g. "01" → 3.2).
 * Only works for KPIs with municipality_type "A".
 */
export function fetchKoladaRegion(kpiId: string, year: number): Promise<Record<string, number>> {
  const key = `region:${kpiId}:${year}`;
  if (!dataCache.has(key)) {
    dataCache.set(key, fetchKoladaKpiData(kpiId, year, code =>
      REGION_CODE_RE.test(code) ? code.slice(2) : null,
    ));
  }
  return dataCache.get(key)!;
}

/** Region labels: reuse COUNTY_NAMES for consistency with the rest of the app. */
export function getKoladaRegionLabels(): Record<string, string> {
  return COUNTY_NAMES;
}

/**
 * Fetch the total (gender=T) value for every municipality for a given KPI and year.
 * Returns a map of 4-digit municipality code → numeric value.
 * Entries with null values or privacy-suppressed data are omitted.
 */
export function fetchKoladaMunicipality(kpiId: string, year: number): Promise<Record<string, number>> {
  const key = `municipality:${kpiId}:${year}`;
  if (!dataCache.has(key)) {
    dataCache.set(key, fetchKoladaKpiData(kpiId, year, code =>
      MUNICIPALITY_CODE_RE.test(code) ? code : null,
    ));
  }
  return dataCache.get(key)!;
}

// ── The years an indicator has ───────────────────────────────────────────────

// Kolada does not say which years an indicator has, and they differ a great deal:
// some start in 1990, some in 2023, surveys come every other year. What it does
// answer in one small request is every year's value for a handful of areas. These
// are spread over the country and over sizes, since a survey is not answered by
// every municipality every time.
const SAMPLE_MUNICIPALITIES = ['0180', '1480', '1280', '0380', '2480', '2584', '1060', '2361', '0114', '1883'];
const SAMPLE_REGIONS        = ['0001', '0014', '0012', '0024'];

export interface KoladaYears {
  Region:       number[];
  Municipality: number[];
}

/** The years an indicator has a total for, per level, in a sample of areas. */
export async function fetchKoladaYears(kpiId: string): Promise<KoladaYears> {
  const regions        = new Set<number>();
  const municipalities = new Set<number>();
  let url: string | null =
    `${BASE_URL}/data/kpi/${kpiId}/municipality/${[...SAMPLE_MUNICIPALITIES, ...SAMPLE_REGIONS].join(',')}?per_page=5000`;

  while (url) {
    const res = await koladaFetch(url, `years fetch (${kpiId})`);
    const page: KoladaPage = await res.json();
    for (const entry of page.values) {
      if (!entry.values.some(v => v.gender === 'T' && v.value != null)) { continue; }
      if (REGION_CODE_RE.test(entry.municipality))            { regions.add(entry.period); }
      else if (MUNICIPALITY_CODE_RE.test(entry.municipality)) { municipalities.add(entry.period); }
    }
    url = proxyUrl(page.next_url);
  }

  const sorted = (years: Set<number>) => [...years].sort((a, b) => a - b);
  return { Region: sorted(regions), Municipality: sorted(municipalities) };
}

// ── KPI catalog ───────────────────────────────────────────────────────────────

export interface KoladaKpiMeta {
  id:                   string;
  title:                string;
  description:          string;
  municipality_type:    'K' | 'L' | 'A' | string;
  operating_area:       string;
  perspective:          string;
  is_divided_by_gender: boolean;
  prel_publication_date: string | null;
  publication_date:     string | null;
}

interface KoladaKpiPage {
  values:       KoladaKpiMeta[];
  count:        number;
  next_url:     string | null;
  previous_url: string | null;
}

/**
 * Fetch every KPI in the Kolada catalog by paginating /v3/kpi.
 * Called by catalogCache — not exported directly; use getKoladaKpiCatalog() instead.
 */
export async function fetchAllKoladaKpis(): Promise<KoladaKpiMeta[]> {
  const kpis: KoladaKpiMeta[] = [];
  let url: string | null = `${BASE_URL}/kpi?per_page=500`;

  while (url) {
    const res = await koladaFetch(url, 'KPI catalog fetch');
    const page: KoladaKpiPage = await res.json();
    kpis.push(...page.values);
    url = proxyUrl(page.next_url);
  }

  return kpis;
}

// ── Scalar fetch (used by descriptors) ────────────────────────────────────────

/**
 * Fetch a scalar KPI result for any supported admin level.
 * Handles Region vs Municipality dispatch and label resolution.
 */
export async function fetchKoladaScalar(
  kpiId: string,
  level: AdminLevel,
  year: number,
  label: string,
  unit: string,
): Promise<ScalarDatasetResult> {
  if (level === 'Region') {
    const values = await fetchKoladaRegion(kpiId, year);
    return { kind: 'scalar', values, labels: getKoladaRegionLabels(), label, unit };
  }
  const [values, labels] = await Promise.all([
    fetchKoladaMunicipality(kpiId, year),
    getKoladaMunicipalityLabels(),
  ]);
  return { kind: 'scalar', values, labels, label, unit };
}

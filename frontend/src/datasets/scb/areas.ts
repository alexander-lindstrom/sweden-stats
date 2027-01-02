/**
 * Selecting every area of a level in an SCB table, and the municipality names.
 *
 * SCB matches wildcards in a selection itself (`*` any run of characters, `?` exactly
 * one), so a query needs no list of area codes. That matters most at RegSO and DeSO:
 * the only place to read their codes is a table's metadata document, about 280 kB
 * compressed for each table, and listing all 6 160 DeSO codes makes a 130 kB request.
 */

import { MetadataResponse } from '@/util/jsonstat';
import { SCB_TABLES } from '@/util/scb';

/** The 21 counties. Listed, because `??` would also match 00, the whole country. */
export const COUNTY_CODES = [
  '01', '03', '04', '05', '06', '07', '08', '09', '10',
  '12', '13', '14', '17', '18', '19', '20', '21', '22', '23', '24', '25',
];

/** All 290 municipalities: the only four-character codes in a Region dimension. */
export const ALL_MUNICIPALITIES = ['????'];

/** The 2025 areas, which the map shows. SCB reports them from 2024 on. */
export const ALL_REGSO = ['*_RegSO2025'];
export const ALL_DESO  = ['*_DeSO2025'];

/**
 * The years SCB has figures for on the 2025 areas. Its tables list those areas for
 * earlier years as well, with every value zero or missing, so a year outside this
 * list gives an empty map and not an error.
 */
export const SMALL_AREA_YEARS = [2024, 2025];

/**
 * The earlier areas, RegSO 2020 and DeSO 2018, which tables up to 2023 use, with bare
 * codes. A DeSO code is the municipality, a letter A–C for how built-up it is, and
 * four digits.
 */
export const ALL_REGSO_2020 = ['????R???'];
export const ALL_DESO_2018  = ['????A????', '????B????', '????C????'];

/** SCB's code for a 2025 RegSO or DeSO area, from the bare code the map uses. */
export function scbAreaCode(level: 'RegSO' | 'DeSO', code: string): string {
  return `${code}_${level}2025`;
}

// TAB637 (medelålder) has the smallest metadata of the tables that list municipalities.
const MUNICIPALITY_NAMES_URL = `${SCB_TABLES}/TAB637/metadata`;

let municipalityNames: Promise<Record<string, string>> | null = null;

/** Municipality names by code. Fetched once; a failed fetch is tried again next time. */
export function getMunicipalityNames(): Promise<Record<string, string>> {
  municipalityNames ??= fetchMunicipalityNames().catch(err => {
    municipalityNames = null;
    throw err;
  });
  return municipalityNames;
}

async function fetchMunicipalityNames(): Promise<Record<string, string>> {
  const res = await fetch(MUNICIPALITY_NAMES_URL);
  if (!res.ok) { throw new Error(`SCB municipality names: ${res.status}`); }
  const metadata: MetadataResponse = await res.json();
  const names: Record<string, string> = {};
  for (const [code, label] of Object.entries(metadata.dimension['Region']?.category.label ?? {})) {
    if (/^\d{4}$/.test(code)) { names[code] = label; }
  }
  return names;
}

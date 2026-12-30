import { JsonStat2Response } from '@/util/scb';
import { MetadataResponse } from '@/util/jsonstat';
import {
  AdminLevel, DatasetDescriptor, ElectionDatasetResult, TimeSeriesNode,
} from '../types';
import { ELECTION_YEARS, PARTY_CODES, PARTY_COLORS, PARTY_LABELS, normalizePartyCode } from '../parties';
import { COUNTY_NAMES } from '../adminLevels';
import { COUNTY_CODES } from './areas';
import { codesOf, forEachCell, queryTable } from './table';

// ── SCB v2beta table IDs ──────────────────────────────────────────────────────
// All fetched directly from the browser — v2beta has CORS enabled, no proxy needed.
// TAB2706 = riksdag, TAB2697 = regionval, TAB2685 = kommunval
const RIKSDAG_TABLE = 'TAB2706';
const REGION_TABLE  = 'TAB2697';
const KOMMUN_TABLE  = 'TAB2685';

// Content codes: antal röster (vote counts), used for aggregating to county/national level.
const COUNT_CODE_RIKSDAG = 'ME0104B6';
const COUNT_CODE_REGION  = 'ME0104B4';
const COUNT_CODE_KOMMUN  = 'ME0104B1';

// Party codes as known to SCB. FP is normalised → L via normalizePartyCode.
const SCB_PARTY_CODES = ['S', 'M', 'SD', 'C', 'V', 'KD', 'MP', 'FP', 'ÖVRIGA'];

// ── Helpers ───────────────────────────────────────────────────────────────────

function nearestElectionYear(year: number): number {
  return ELECTION_YEARS.reduce((prev, curr) =>
    Math.abs(curr - year) < Math.abs(prev - year) ? curr : prev,
  );
}

// ── v2beta fetch helpers ──────────────────────────────────────────────────────

function metaUrl(tableId: string): string {
  return `https://api.scb.se/OV0104/v2beta/api/v2/tables/${tableId}/metadata`;
}

/** Votes per municipality and party in a table, for the election years given. */
function queryVotes(tableId: string, contentCode: string, municipalities: string[], years: number[]): Promise<JsonStat2Response> {
  return queryTable(tableId, {
    Region:       municipalities,
    Partimm:      SCB_PARTY_CODES,
    ContentsCode: [contentCode],
    Tid:          years.map(String),
  });
}

// ── Municipality code cache (per table) ──────────────────────────────────────

const muniCodeCache: Record<string, { codes: string[]; labels: Record<string, string> }> = {};

async function getMuniCodes(
  tableId: string,
): Promise<{ codes: string[]; labels: Record<string, string> }> {
  if (muniCodeCache[tableId]) { return muniCodeCache[tableId]; }

  const res = await fetch(metaUrl(tableId));
  if (!res.ok) { throw new Error(`SCB metadata ${tableId}: ${res.status}`); }
  const metadata: MetadataResponse = await res.json();

  const regionCat = metadata.dimension['Region']?.category;
  if (!regionCat) { throw new Error(`SCB metadata ${tableId}: Region dimension not found`); }

  const codes: string[]                = [];
  const labels: Record<string, string> = {};
  for (const [code, label] of Object.entries(regionCat.label)) {
    // Municipality codes are exactly 4 digits; TAB2706 also contains VR-prefix valkrets entries.
    if (code.length === 4 && !/^VR/i.test(code)) {
      codes.push(code);
      labels[code] = label;
    }
  }

  muniCodeCache[tableId] = { codes, labels };
  return muniCodeCache[tableId];
}

// ── JSON-stat2 parser ─────────────────────────────────────────────────────────

/** Votes per area and party, with SCB's party codes as ours (FP is L). */
function countVotes(data: JsonStat2Response): Record<string, Record<string, number>> {
  const counts: Record<string, Record<string, number>> = {};
  forEachCell(data, ['Region', 'Partimm'], (votes, [region, scbParty]) => {
    if (votes === null) { return; }
    const party = normalizePartyCode(scbParty);
    counts[region] ??= {};
    counts[region][party] = (counts[region][party] ?? 0) + votes;
  });
  return counts;
}

// ── Build ElectionDatasetResult from raw counts ───────────────────────────────

function buildElectionResult(
  counts:       Record<string, Record<string, number>>,
  labels:       Record<string, string>,
  label:        string,
  electionType: ElectionDatasetResult['electionType'],
): ElectionDatasetResult {
  const partyVotes:  Record<string, Record<string, number>> = {};
  const winnerByGeo: Record<string, string>                 = {};

  for (const [geoCode, partyCounts] of Object.entries(counts)) {
    const total = Object.values(partyCounts).reduce((s, v) => s + v, 0);
    if (total === 0) { continue; }

    const shares: Record<string, number> = {};
    let winnerCode  = '';
    let winnerShare = -1;

    for (const [party, count] of Object.entries(partyCounts)) {
      const share = (count / total) * 100;
      shares[party] = Math.round(share * 10) / 10;
      if (share > winnerShare) { winnerShare = share; winnerCode = party; }
    }

    partyVotes[geoCode]  = shares;
    winnerByGeo[geoCode] = winnerCode;
  }

  return { kind: 'election', partyVotes, winnerByGeo, labels, label, unit: '%', electionType };
}

// ── DeSO / RegSO fetch (backend static JSON) ──────────────────────────────────

const BACKEND = '';

/** Elections projected from polling districts onto DeSO and RegSO (processing/process_election_geodata.py). */
const PROJECTED_YEARS = [2022, 2026];

async function fetchDesoRegsoLevel(
  electionId:   string,
  level:        'DeSO' | 'RegSO',
  year:         number,
): Promise<ElectionDatasetResult> {
  if (!PROJECTED_YEARS.includes(year)) {
    throw new Error(`Election "${electionId}": no ${level} results for ${year}`);
  }
  const levelParam = level === 'DeSO' ? 'deso' : 'regso';
  const url = `${BACKEND}/api/election-geodata/${electionId}/${year}/${levelParam}`;
  const res = await fetch(url);
  if (!res.ok) { throw new Error(`Election geodata ${url}: ${res.status} ${res.statusText}`); }
  const raw = await res.json() as Omit<ElectionDatasetResult, 'kind'>;
  return { kind: 'election', ...raw };
}

// ── Core municipality data fetch ──────────────────────────────────────────────

/**
 * Fetch vote counts for all municipalities in a table for a single year.
 * Metadata labels are used (already clean, no valkrets suffixes).
 */
async function fetchMuniData(
  tableId:     string,
  contentCode: string,
  year:        number,
): Promise<{ counts: Record<string, Record<string, number>>; labels: Record<string, string> }> {
  const electionYear         = nearestElectionYear(year);
  const { codes, labels }    = await getMuniCodes(tableId);

  const raw = await queryVotes(tableId, contentCode, codes, [electionYear]);
  return { counts: countVotes(raw), labels };
}

// ── Fetch by level ────────────────────────────────────────────────────────────

async function fetchCountryLevel(
  tableId:      string,
  contentCode:  string,
  year:         number,
  label:        string,
  electionType: ElectionDatasetResult['electionType'],
): Promise<ElectionDatasetResult> {
  const { counts: muniCounts, labels: muniLabels } = await fetchMuniData(tableId, contentCode, year);

  const national: Record<string, number> = {};
  for (const partyCounts of Object.values(muniCounts)) {
    for (const [party, count] of Object.entries(partyCounts)) {
      national[party] = (national[party] ?? 0) + count;
    }
  }

  return buildElectionResult({ SE: national }, { SE: 'Sverige', ...muniLabels }, label, electionType);
}

async function fetchRegionLevel(
  tableId:      string,
  contentCode:  string,
  year:         number,
  label:        string,
  electionType: ElectionDatasetResult['electionType'],
): Promise<ElectionDatasetResult> {
  const { counts: muniCounts } = await fetchMuniData(tableId, contentCode, year);

  const countyCounts: Record<string, Record<string, number>> = {};
  for (const code of COUNTY_CODES) { countyCounts[code] = {}; }

  for (const [muniCode, partyCounts] of Object.entries(muniCounts)) {
    const countyCode = muniCode.slice(0, 2);
    if (!countyCounts[countyCode]) { continue; }
    for (const [party, count] of Object.entries(partyCounts)) {
      countyCounts[countyCode][party] = (countyCounts[countyCode][party] ?? 0) + count;
    }
  }

  const countyLabels: Record<string, string> = {};
  for (const code of COUNTY_CODES) { countyLabels[code] = COUNTY_NAMES[code] ?? code; }

  return buildElectionResult(countyCounts, countyLabels, label, electionType);
}

async function fetchMunicipalityLevel(
  tableId:      string,
  contentCode:  string,
  year:         number,
  label:        string,
  electionType: ElectionDatasetResult['electionType'],
): Promise<ElectionDatasetResult> {
  const { counts, labels } = await fetchMuniData(tableId, contentCode, year);
  return buildElectionResult(counts, labels, label, electionType);
}

// ── Time series ───────────────────────────────────────────────────────────────

/**
 * Fetch party vote-share time series across all election years.
 * If areaCode is provided (2-digit county or 4-digit municipality), the series
 * is scoped to that area; otherwise a national aggregate is returned.
 */
async function fetchElectionTimeSeries(
  tableId:     string,
  contentCode: string,
  areaCode?:   string,
): Promise<TimeSeriesNode[]> {
  const { codes } = await getMuniCodes(tableId);

  const raw = await queryVotes(tableId, contentCode, codes, [...ELECTION_YEARS]);

  // Votes per election year and party, in the area asked for.
  const yearPartyCount: Record<string, Record<string, number>> = {};
  for (const year of codesOf(raw, 'Tid')) { yearPartyCount[year] = {}; }

  forEachCell(raw, ['Region', 'Partimm', 'Tid'], (votes, [region, scbParty, year]) => {
    if (votes === null || votes === 0) { return; }
    // A county is its municipalities (the first two digits); a municipality is itself.
    if (areaCode && !region.startsWith(areaCode)) { return; }
    const party = normalizePartyCode(scbParty);
    yearPartyCount[year][party] = (yearPartyCount[year][party] ?? 0) + votes;
  });

  // Convert counts to shares per year, then build TimeSeriesNode per party.
  const partyPoints: Record<string, Array<{ date: string; value: number }>> = {};

  for (const [yearStr, partyCounts] of Object.entries(yearPartyCount)) {
    const yearNum = parseInt(yearStr, 10);
    if (!ELECTION_YEARS.includes(yearNum as (typeof ELECTION_YEARS)[number])) { continue; }

    const total = Object.values(partyCounts).reduce((s, v) => s + v, 0);
    if (total === 0) { continue; }

    for (const [party, count] of Object.entries(partyCounts)) {
      if (!partyPoints[party]) { partyPoints[party] = []; }
      partyPoints[party].push({
        date:  `${yearNum}-09-15`, // approximate (Swedish elections are held in September)
        value: Math.round((count / total) * 1000) / 10,
      });
    }
  }

  return PARTY_CODES
    .filter(p => (partyPoints[p]?.length ?? 0) > 0)
    .map(p => ({
      id:     p,
      label:  PARTY_LABELS[p] ?? p,
      points: partyPoints[p].sort((a, b) => a.date.localeCompare(b.date)),
    }));
}

// ── Dataset descriptor factory ────────────────────────────────────────────────

function makeElectionDescriptor(opts: {
  id:           string;
  label:        string;
  shortLabel:   string;
  tableId:      string;
  contentCode:  string;
  electionType: ElectionDatasetResult['electionType'];
  geodataId:    string;  // backend election slug (riksdag / regionval / kommunval)
}): DatasetDescriptor {
  const { id, label, shortLabel, tableId, contentCode, electionType, geodataId } = opts;

  async function fetchElection(level: AdminLevel, year: number): Promise<ElectionDatasetResult> {
    switch (level) {
      case 'Country':      return fetchCountryLevel(tableId, contentCode, year, label, electionType);
      case 'Region':       return fetchRegionLevel(tableId, contentCode, year, label, electionType);
      case 'Municipality': return fetchMunicipalityLevel(tableId, contentCode, year, label, electionType);
      case 'DeSO':         return fetchDesoRegsoLevel(geodataId, 'DeSO',  year);
      case 'RegSO':        return fetchDesoRegsoLevel(geodataId, 'RegSO', year);
      default: throw new Error(`Election dataset "${id}": unsupported level "${level}"`);
    }
  }

  return {
    id,
    label,
    shortLabel,
    category:        'val' as const,
    group:           'val',
    groupLabel:      'Val',
    source:          'SCB',
    // DeSO and RegSO are our own projection of Valmyndigheten's results per polling district.
    sourceByLevel:   { DeSO: 'Valmyndigheten', RegSO: 'Valmyndigheten' },
    timeSeriesUnit:  '% av rösterna',
    availableYears: [...ELECTION_YEARS],
    yearsByLevel:   { DeSO: PROJECTED_YEARS, RegSO: PROJECTED_YEARS },
    supportedLevels: ['Country', 'Region', 'Municipality', 'DeSO', 'RegSO'],
    supportedViews:  ['map', 'chart', 'table'],
    supportedViewsByLevel: {
      Country:      ['chart'],
      Region:       ['map', 'chart', 'table'],
      Municipality: ['map', 'chart', 'table'],
      DeSO:         ['map', 'table'],
      RegSO:        ['map', 'table'],
    },
    chartTypes: {
      Country:      ['multiline'],
      Region:       ['party-ranking', 'election-bar', 'multiline'],
      Municipality: ['party-ranking', 'election-bar', 'multiline'],
      DeSO:         ['party-ranking', 'election-bar'],
      RegSO:        ['party-ranking', 'election-bar'],
    },
    fetch:           fetchElection,
    fetchTimeSeries: (_level, featureCode) =>
      fetchElectionTimeSeries(tableId, contentCode, featureCode),
  };
}

// ── Exports ───────────────────────────────────────────────────────────────────

export const riksdagsval = makeElectionDescriptor({
  id:           'riksdagsval',
  label:        'Riksdagsval',
  shortLabel:   'Riksdag',
  tableId:      RIKSDAG_TABLE,
  contentCode:  COUNT_CODE_RIKSDAG,
  electionType: 'riksdag',
  geodataId:    'riksdag',
});

export const regionval = makeElectionDescriptor({
  id:           'regionval',
  label:        'Regionval',
  shortLabel:   'Region',
  tableId:      REGION_TABLE,
  contentCode:  COUNT_CODE_REGION,
  electionType: 'region',
  geodataId:    'regionval',
});

export const kommunval = makeElectionDescriptor({
  id:           'kommunval',
  label:        'Kommunval',
  shortLabel:   'Kommun',
  tableId:      KOMMUN_TABLE,
  contentCode:  COUNT_CODE_KOMMUN,
  electionType: 'municipality',
  geodataId:    'kommunval',
});

export { PARTY_COLORS, PARTY_LABELS, PARTY_CODES };

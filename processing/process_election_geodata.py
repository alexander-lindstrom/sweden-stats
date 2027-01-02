"""
process_election_geodata.py

Projects Valmyndigheten's election results, which are counted per polling
district (valdistrikt), onto DeSO and RegSO areas.

    python processing/process_election_geodata.py            # every year below
    python processing/process_election_geodata.py 2026

Inputs, per election year (README: Election data says where they come from):
  data/valmyndigheten/<year>/valdistrikt/*.zip    district boundaries (GeoJSON)
  data/valmyndigheten/<year>/valresultat/*.xlsx   votes per district, final count
  data/geopackage/DeSO_2025_clipped.gpkg          from build_geodata.py, which also
                                                  writes the *_labels.json read here
  SCB table TAB6574                               residents per DeSO by age, fetched

Outputs, per year and election (riksdag, regionval, kommunval):
  data/elections/<election>_<year>_deso.json
  data/elections/<election>_<year>_regso.json

Each is an ElectionDatasetResult-shaped JSON (partyVotes, winnerByGeo, labels).

Method
------
1. Votes. Only valid votes count, so shares are of valid votes, as in SCB's
   tables for municipalities. Votes counted centrally after election day
   (uppsamlingsdistrikt, about 5 %) belong to a municipality but to no district;
   each party's are spread over that municipality's districts in proportion to
   the party's votes there.

2. Districts to DeSO. A district's votes are split between the DeSO areas it
   overlaps in proportion to the adults estimated to live in each overlap:
   the DeSO's adult residents times the share of the DeSO's land the overlap
   covers. Every vote lands somewhere, and an overlap in a sparsely populated
   area takes few votes however large it is. Splitting by area alone gives
   DeSO areas with several times more votes than residents.

   Overlaps are only counted within one municipality, so a municipality's
   projected votes equal its official ones.

3. RegSO. A RegSO is a union of DeSO areas, so its votes are their sum.

What it assumes: residents are spread evenly over a DeSO's land, and the
population of the nearest year SCB has for the 2025 DeSO areas stands in for
the electorate of the election year.
"""

import io
import json
import sys
import urllib.request
import zipfile
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd

# ── Paths ─────────────────────────────────────────────────────────────────────

ROOT           = Path(__file__).parent.parent
SOURCE_DIR     = ROOT / 'data' / 'valmyndigheten'
GEOPACKAGE_DIR = ROOT / 'data' / 'geopackage'
OUT_DIR        = ROOT / 'data' / 'elections'

DESO_GPKG = GEOPACKAGE_DIR / 'DeSO_2025_clipped.gpkg'

YEARS = [2022, 2026]

# ── Elections ─────────────────────────────────────────────────────────────────
# id → (word in the vote file's name, sheet, electionType, label)

ELECTIONS = {
    'riksdag':   ('riksdag', 'roster_RD', 'riksdag',      'Riksdagsval'),
    'regionval': ('region',  'roster_RF', 'region',       'Regionval'),
    'kommunval': ('kommun',  'roster_KF', 'municipality', 'Kommunval'),
}

# ── Party name → canonical code ───────────────────────────────────────────────
# Other parties keep their name; to_result() folds the small ones into ÖVRIGA.

PARTY_MAP = {
    'Arbetarepartiet-Socialdemokraterna':  'S',
    'Moderaterna':                         'M',
    'Sverigedemokraterna':                 'SD',
    'Centerpartiet':                       'C',
    'Vänsterpartiet':                      'V',
    'Kristdemokraterna':                   'KD',
    'Miljöpartiet de gröna':               'MP',
    'Liberalerna (tidigare Folkpartiet)':  'L',
    'Liberalerna':                         'L',
    # Valid votes that the 2022 files do not give a party for.
    'övriga anmälda partier':              'ÖVRIGA',
}
MAIN_PARTIES = set(PARTY_MAP.values()) - {'ÖVRIGA'}

# Rows of the vote sheets that are not valid votes for a party. The 2022 files
# name the invalid votes in the first form, the 2026 files in the second.
TOTAL_ROW = 'Summa giltiga röster'
NOT_A_PARTY = {
    TOTAL_ROW, 'Valdeltagande', 'Röstberättigade',
    'blanka röster', 'övriga ogiltiga', 'ej anmält deltagande',
    'Ogiltiga röster - blanka', 'Ogiltiga röster - övriga',
    'Ogiltiga röster - ej anmälda partier',
}

# A party other than the eight keeps its own name if it reaches this share (%)
# in at least one area; the rest are folded into ÖVRIGA.
LOCAL_PARTY_THRESHOLD = 0.5

# ── SCB: adults per DeSO ──────────────────────────────────────────────────────

SCB_TABLE = 'https://statistikdatabasen.scb.se/api/v2/tables/TAB6574/data?outputFormat=json-stat2'
# The right to vote starts at 18; the table has five-year bands, so two fifths
# of the 15-19 band stand in for the 18- and 19-year-olds.
AGE_BANDS = ['15-19', '20-24', '25-29', '30-34', '35-39', '40-44', '45-49',
             '50-54', '55-59', '60-64', '65-69', '70-74', '75-79', '80-']


def scb_query(region: list[str], ages: list[str], years: list[str]) -> dict:
    body = json.dumps({'selection': [
        {'variableCode': 'Region',       'valueCodes': region},
        {'variableCode': 'Alder',        'valueCodes': ages},
        {'variableCode': 'Kon',          'valueCodes': ['1+2']},
        {'variableCode': 'ContentsCode', 'valueCodes': ['000007Y7']},
        {'variableCode': 'Tid',          'valueCodes': years},
    ]}).encode()
    request = urllib.request.Request(SCB_TABLE, data=body, headers={'Content-Type': 'application/json'})
    with urllib.request.urlopen(request, timeout=180) as response:
        return json.loads(response.read())


def ordered(stat: dict, dimension: str) -> list[str]:
    index = stat['dimension'][dimension]['category']['index']
    return sorted(index, key=index.get)


def load_adults(election_year: int, probe_deso: str) -> tuple[pd.Series, int]:
    """Adults per DeSO, for the year nearest the election that SCB has for the 2025 areas."""
    probe = scb_query([f'{probe_deso}_DeSO2025'], ['totalt'], ['*'])
    with_data = [int(y) for y, v in zip(ordered(probe, 'Tid'), probe['value']) if v]
    year = min(with_data, key=lambda y: (abs(y - election_year), -y))

    stat  = scb_query(['*_DeSO2025'], AGE_BANDS, [str(year)])
    codes = [c.split('_')[0] for c in ordered(stat, 'Region')]
    cells = np.array([v or 0 for v in stat['value']], dtype=float).reshape(len(codes), len(AGE_BANDS))
    cells[:, 0] *= 0.4
    return pd.Series(cells.sum(axis=1), index=codes), year

# ── Load boundaries ───────────────────────────────────────────────────────────

def load_districts(year: int) -> gpd.GeoDataFrame:
    """Every district of the election, from one national zip or one zip per län."""
    folder = SOURCE_DIR / str(year) / 'valdistrikt'
    frames = []
    for zip_path in sorted(folder.glob('*.zip')):
        with zipfile.ZipFile(zip_path) as z:
            for name in z.namelist():
                if not name.endswith(('.json', '.geojson')):
                    continue
                gdf = gpd.read_file(io.BytesIO(z.read(name)))
                # 2022: 'Lkfv'. 2026: 'Valdistriktskod'.
                code = 'Lkfv' if 'Lkfv' in gdf.columns else 'Valdistriktskod'
                # The coordinates are SWEREF 99 TM, which the 2022 files do not declare.
                gdf = gdf.set_crs('EPSG:3006', allow_override=True)
                frames.append(gdf.rename(columns={code: 'district'})[['district', 'geometry']])
    if not frames:
        sys.exit(f'No district boundaries in {folder}')

    districts = gpd.GeoDataFrame(pd.concat(frames, ignore_index=True), crs='EPSG:3006')
    districts['district'] = districts['district'].astype(str).str.strip()
    districts.geometry = districts.geometry.make_valid()
    assert districts['district'].is_unique, 'a district appears twice in the boundary files'
    print(f'  {len(districts)} districts')
    return districts


def load_deso() -> gpd.GeoDataFrame:
    deso = gpd.read_file(DESO_GPKG, layer='DeSO_2025')[['desokod', 'regsokod', 'kommunkod', 'geometry']]
    deso.geometry = deso.geometry.make_valid()
    return deso

# ── Districts → DeSO ──────────────────────────────────────────────────────────

def compute_weights(districts: gpd.GeoDataFrame, deso: gpd.GeoDataFrame, adults: pd.Series) -> pd.DataFrame:
    """[district, desokod, weight]: the share of a district's votes that goes to a DeSO. Sums to 1 per district."""
    deso = deso[['desokod', 'kommunkod', 'geometry']].copy()
    deso['deso_area'] = deso.geometry.area

    pairs = gpd.overlay(districts, deso, how='intersection', keep_geom_type=True)
    pairs['area'] = pairs.geometry.area
    pairs = pairs[pairs['area'] > 0].drop(columns='geometry')

    # A district lies in one municipality; an overlap with another one's DeSO is
    # a sliver where the two boundary sets disagree. Keep those only for a
    # district that has nothing else.
    same  = pairs['district'].str[:4] == pairs['kommunkod']
    pairs = pairs[same | ~pairs['district'].isin(pairs.loc[same, 'district'])].copy()

    pairs['people'] = pairs['desokod'].map(adults).fillna(0) * pairs['area'] / pairs['deso_area']
    people_in_district = pairs.groupby('district')['people'].transform('sum')
    area_in_district   = pairs.groupby('district')['area'].transform('sum')
    # No residents in anything the district overlaps: fall back to area.
    pairs['weight'] = np.where(
        people_in_district > 0,
        pairs['people'] / people_in_district.where(people_in_district > 0, 1),
        pairs['area'] / area_in_district,
    )

    unplaced = set(districts['district']) - set(pairs['district'])
    print(f'  {len(pairs)} overlaps; districts outside every DeSO: {len(unplaced)}')
    return pairs[['district', 'desokod', 'weight']]

# ── Votes ─────────────────────────────────────────────────────────────────────

def find_vote_file(year: int, word: str) -> Path:
    folder  = SOURCE_DIR / str(year) / 'valresultat'
    matches = [p for p in folder.glob('*.xlsx') if word in p.name.lower()]
    if len(matches) != 1:
        sys.exit(f'Expected one vote file with "{word}" in its name in {folder}, found {len(matches)}')
    return matches[0]


def load_votes(year: int, word: str, sheet: str) -> pd.DataFrame:
    """Valid votes as a table of district × party, central-count votes spread over the districts."""
    df = pd.read_excel(find_vote_file(year, word), sheet_name=sheet, dtype=str)
    df.columns = df.columns.str.strip()
    party_col  = 'Parti' if 'Parti' in df.columns else 'Parti/kategori'   # 2022, 2026

    df['code']  = df['Valdistriktskod'].str.strip()
    df['party'] = df[party_col].str.strip()
    df['votes'] = pd.to_numeric(df['Röster']).fillna(0).astype(float)

    stated = df.loc[df['party'] == TOTAL_ROW, 'votes'].sum()
    df     = df[~df['party'].isin(NOT_A_PARTY)].copy()
    # Guards the list above: a row for something else than a party would show here.
    assert df['votes'].sum() == stated, f'party votes {df["votes"].sum():.0f} ≠ stated valid votes {stated:.0f}'

    df['party'] = df['party'].map(PARTY_MAP).fillna(df['party'])
    table = df.groupby(['code', 'party'])['votes'].sum().unstack(fill_value=0.0)

    # Districts have eight digits (municipality + four); the central counts have
    # six (municipality + two) and no boundary.
    in_district = table[table.index.str.len() == 8]
    central     = table[table.index.str.len() != 8]
    municipality_of = in_district.index.str[:4]

    central_by_mun  = central.groupby(central.index.str[:4]).sum()
    district_by_mun = in_district.groupby(municipality_of).sum()
    assert set(central_by_mun.index) <= set(district_by_mun.index), 'central count for a municipality without districts'
    central_by_mun  = central_by_mun.reindex(district_by_mun.index, fill_value=0.0)

    # A party's central votes follow its district votes. Where it has none in
    # the municipality's districts, they follow the districts' total votes.
    has_votes  = district_by_mun > 0
    factor     = 1 + (central_by_mun / district_by_mun.where(has_votes, 1)).where(has_votes, 0)
    leftover   = central_by_mun.where(~has_votes, 0)
    size       = in_district.sum(axis=1)
    size_share = size / size.groupby(municipality_of).transform('sum')

    votes = (
        in_district * factor.reindex(municipality_of).to_numpy()
        + leftover.reindex(municipality_of).to_numpy() * size_share.to_numpy()[:, None]
    )
    assert abs(votes.to_numpy().sum() - stated) < 1, 'votes lost when spreading the central count'

    print(f'  {len(votes)} districts, {stated:.0f} valid votes, {central.to_numpy().sum() / stated:.1%} counted centrally')
    return votes

# ── Project ───────────────────────────────────────────────────────────────────

def project(votes: pd.DataFrame, weights: pd.DataFrame, deso: gpd.GeoDataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Vote counts per DeSO and per RegSO, area × party."""
    pairs = weights[weights['district'].isin(votes.index)]
    contributions = votes.reindex(pairs['district']).to_numpy() * pairs['weight'].to_numpy()[:, None]
    by_deso = pd.DataFrame(contributions, columns=votes.columns).groupby(pairs['desokod'].to_numpy()).sum()

    regso_of = deso.set_index('desokod')['regsokod']
    by_regso = by_deso.groupby(regso_of.reindex(by_deso.index).to_numpy()).sum()
    placed   = by_deso.to_numpy().sum() / votes.to_numpy().sum()
    print(f'  {placed:.2%} of the votes placed, in {len(by_deso)} DeSO and {len(by_regso)} RegSO')
    return by_deso, by_regso


def to_result(counts: pd.DataFrame, labels: dict[str, str], label: str, election_type: str, year: int) -> dict:
    counts = counts[counts.sum(axis=1) > 0]
    shares = counts.div(counts.sum(axis=1), axis=0) * 100

    local  = [p for p in shares.columns if p not in MAIN_PARTIES]
    keep   = [p for p in local if p != 'ÖVRIGA' and shares[p].max() >= LOCAL_PARTY_THRESHOLD]
    folded = [p for p in local if p not in keep or p == 'ÖVRIGA']
    shares = shares.drop(columns=folded).assign(ÖVRIGA=shares[folded].sum(axis=1))

    winner  = shares.idxmax(axis=1)
    rounded = shares.round(1)
    # A party without votes in an area is left out of it.
    party_votes = {
        code: {party: share for party, share in row.items() if share > 0}
        for code, row in rounded.to_dict(orient='index').items()
    }

    print(f'    {len(party_votes)} areas | {len(keep)} local parties kept, {len(folded)} folded into ÖVRIGA')
    return {
        'partyVotes':   party_votes,
        'winnerByGeo':  winner.to_dict(),
        'labels':       {code: labels.get(code, code) for code in party_votes},
        'label':        label,
        'unit':         '%',
        'electionType': election_type,
        'year':         year,
    }

# ── Main ──────────────────────────────────────────────────────────────────────

def build_year(year: int, deso: gpd.GeoDataFrame, labels: dict[str, dict[str, str]]) -> None:
    print(f'\n── {year} ──')
    districts = load_districts(year)
    adults, population_year = load_adults(year, deso['desokod'].iloc[0])
    print(f'  {adults.sum():.0f} adults in {len(adults)} DeSO (SCB, {population_year})')
    weights = compute_weights(districts, deso, adults)

    for election_id, (word, sheet, election_type, label) in ELECTIONS.items():
        print(f'{election_id} {year}')
        votes   = load_votes(year, word, sheet)
        missing = set(votes.index) - set(districts['district'])
        assert not missing, f'{len(missing)} districts have votes but no boundary'

        by_deso, by_regso = project(votes, weights, deso)
        for level, counts in (('deso', by_deso), ('regso', by_regso)):
            result = to_result(counts, labels[level], label, election_type, year)
            path   = OUT_DIR / f'{election_id}_{year}_{level}.json'
            path.write_text(json.dumps(result, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
            print(f'    {path.name} ({path.stat().st_size // 1024} kB)')


def main() -> None:
    years = [int(a) for a in sys.argv[1:]] or YEARS
    OUT_DIR.mkdir(exist_ok=True)
    deso   = load_deso()
    labels = {
        level: json.loads((OUT_DIR / f'{level}_labels.json').read_text(encoding='utf-8'))
        for level in ('deso', 'regso')
    }
    print(f'{len(deso)} DeSO areas')
    for year in years:
        build_year(year, deso, labels)
    print('\nDone.')


if __name__ == '__main__':
    main()

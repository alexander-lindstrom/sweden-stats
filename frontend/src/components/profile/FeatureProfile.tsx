import type { AdminLevel, ScalarDatasetResult } from '@/datasets/types';
import { LEVEL_LABELS, LEVEL_BADGE } from '@/datasets/adminLevels';
import { PopulationPyramid } from '@/components/visualizations/PopulationPyramid';
import { ElectionDonut } from '@/components/visualizations/ElectionDonut';
import { ProfileSection } from './ProfileSection';
import { ProfileCard } from './ProfileCard';
import { RadarChart } from './RadarChart';
import { Sparkline } from './Sparkline';
import { Spinner } from '@/components/ui/Spinner';
import { SectionLabel } from '@/components/ui/SectionLabel';
import { UI } from '@/theme';
import { useAreaStats, AREA_STATS_YEAR, buildRadarAxes, toPanelStats } from '@/hooks/useAreaStats';
import {
  usePopulationSparkline, useRiksdagsvalVotes, useAgePyramid,
  ELECTION_YEAR, ELECTION_LEVELS, SPARKLINE_LEVELS, PYRAMID_LEVELS,
} from '@/hooks/useAreaExtras';
import { autoDecimals, differenceUnit, formatNumber, formatSigned } from '@/utils/format';

const STAT_YEAR = AREA_STATS_YEAR;

const PEER_LABEL: Record<AdminLevel, string> = {
  Country:      'länder',
  Region:       'län',
  Municipality: 'kommuner',
  RegSO:        'RegSO-områden',
  DeSO:         'DeSO-områden',
};

/** The mean of the level's areas, which a stat is set against: not the country's figure. */
const MEAN_LABEL: Record<AdminLevel, string> = {
  Country:      'snitt',
  Region:       'länssnitt',
  Municipality: 'kommunsnitt',
  RegSO:        'RegSO-snitt',
  DeSO:         'DeSO-snitt',
};

// ── Area colour coding ────────────────────────────────────────────────────────
// The selected area is in the brand colour and the compared area in the compare
// colour everywhere: the header's dots, the stat rows, the legends and the lines
// and polygons of the radar and the trend. The selection panel does the same.

type AreaRole = 'primary' | 'comparison';

const ROLE_DOT: Record<AreaRole, string> = {
  primary:    'bg-brand-500',
  comparison: 'bg-compare-500',
};

function AreaDot({ role, className = '' }: { role: AreaRole; className?: string }) {
  return <span className={`w-2 h-2 rounded-full flex-shrink-0 ${ROLE_DOT[role]} ${className}`} />;
}

/** Colour dot + name, so every card says which area it shows. */
function AreaTag({ role, children, className = '' }: { role: AreaRole; children: React.ReactNode; className?: string }) {
  return (
    <div className={`flex items-center gap-1.5 min-w-0 ${className}`}>
      <AreaDot role={role} />
      <div className="truncate min-w-0">{children}</div>
    </div>
  );
}

// ── Key stats ─────────────────────────────────────────────────────────────────

interface StatVal { value: number; mean: number | null; }

function toStatVal(result: ScalarDatasetResult | null, code: string): StatVal | null {
  if (!result) { return null; }
  const v = result.values[code];
  if (!Number.isFinite(v)) { return null; }
  const all  = Object.values(result.values).filter(Number.isFinite) as number[];
  const mean = all.length > 0 ? all.reduce((a, b) => a + b, 0) / all.length : null;
  return { value: v as number, mean };
}

function valueOf(result: ScalarDatasetResult | null, code: string): number | null {
  const v = result?.values[code];
  return Number.isFinite(v) ? (v as number) : null;
}

/** Single-area stat: the value against the mean of all peer areas. */
function StatMini({ label, value, mean, unit, meanLabel }: {
  label:     string;
  value:     number | null;
  mean:      number | null;
  unit:      string;
  /** What the mean is of: "kommunsnitt". */
  meanLabel: string;
}) {
  // The difference is given as exactly as the value it is beside.
  const decimals = value !== null ? autoDecimals(value) : 0;
  const delta    = value !== null && mean !== null ? value - mean : null;
  const shown    = delta !== null ? formatNumber(Math.abs(delta), decimals) : '';
  const level    = shown === formatNumber(0, decimals);

  return (
    <div className={`${UI.card} min-w-0`}>
      <SectionLabel className="mb-1 block whitespace-normal leading-tight">{label}</SectionLabel>
      {value === null ? (
        <div className="text-sm text-neutral-300">—</div>
      ) : (
        <>
          <div className="flex flex-wrap items-baseline gap-x-1.5">
            <span className={`${UI.statValue} whitespace-nowrap`}>{formatNumber(value)}</span>
            {unit && <span className={`${UI.statUnit} font-medium`}>{unit}</span>}
          </div>
          {delta !== null && (
            <div className={`text-2xs tabular-nums mt-1 leading-tight ${
              level ? UI.deltaNeutral : delta > 0 ? UI.deltaPositive : UI.deltaNegative
            }`}>
              {level
                ? `i nivå med ${meanLabel}`
                : delta > 0
                  ? `↑ ${shown} över ${meanLabel}`
                  : `↓ ${shown} under ${meanLabel}`}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function StatValueRow({ role, value, decimals, loading = false }: { role: AreaRole; value: number | null; decimals: number; loading?: boolean }) {
  return (
    <div className="flex items-center gap-1.5 min-w-0">
      <AreaDot role={role} />
      <span className="text-base font-bold tabular-nums text-neutral-900 truncate">
        {loading ? '…' : value === null ? '—' : formatNumber(value, decimals, true)}
      </span>
    </div>
  );
}

/**
 * Two-area stat: both values with their colour dots and the difference
 * (selected minus comparison). Replaces the peer-mean delta in compare mode;
 * the percentile radar below still covers "how does each rank". The unit stands
 * once, beside the label, and the two values keep the same number of decimals.
 */
function StatCompareMini({ label, unit, a, b, bLoading }: {
  label:    string;
  unit:     string;
  a:        number | null;
  b:        number | null;
  bLoading: boolean;
}) {
  const delta      = a !== null && b !== null ? a - b : null;
  const deltaColor = delta === null || delta === 0
    ? UI.deltaNeutral
    : delta > 0 ? 'text-brand-600' : 'text-compare-600';
  const decimals = Math.max(a !== null ? autoDecimals(a) : 0, b !== null ? autoDecimals(b) : 0);
  // Said only where it is not the label's unit: two percentages differ by percentage points.
  const deltaUnit = differenceUnit(unit) !== unit ? differenceUnit(unit) : '';

  return (
    <div className={`${UI.card} min-w-0`}>
      <div className="mb-1.5 flex flex-wrap items-baseline gap-x-1.5 leading-tight">
        <SectionLabel className="whitespace-normal leading-tight">{label}</SectionLabel>
        {unit && <span className="text-2xs text-neutral-500">{unit}</span>}
      </div>
      <div className="space-y-1">
        <StatValueRow role="primary"    value={a} decimals={decimals} />
        <StatValueRow role="comparison" value={b} decimals={decimals} loading={bLoading} />
      </div>
      <div className={`text-2xs tabular-nums mt-1.5 leading-tight ${deltaColor}`}>
        {delta === null
          ? (bLoading ? '…' : '—')
          : `Skillnad ${formatSigned(delta, decimals, true)} ${deltaUnit}`.trim()}
      </div>
    </div>
  );
}

// ── Chart helpers ─────────────────────────────────────────────────────────────

type PyramidRows = Parameters<typeof PopulationPyramid>[0]['data'];

function SeriesLegend({ primary, comparison }: { primary: string; comparison: string }) {
  return (
    <div className="flex items-center gap-3 mt-2 justify-center">
      <span className="flex items-center gap-1 text-2xs text-neutral-500">
        <span className="w-2.5 h-0.5 rounded bg-brand-500 inline-block" />
        {primary}
      </span>
      <span className="flex items-center gap-1 text-2xs text-neutral-500">
        <span className="w-2.5 h-0.5 rounded bg-compare-500 inline-block" />
        {comparison}
      </span>
    </div>
  );
}

function PyramidCard({ role, label, tagged, pyramid, beside }: {
  role:    AreaRole;
  label:   string;
  /** Show the colour dot; only meaningful when two pyramids sit side by side. */
  tagged:  boolean;
  pyramid: { rows: PyramidRows; loading: boolean };
  /** The other area's rows, so that the two pyramids share one scale. */
  beside?: PyramidRows;
}) {
  return (
    <ProfileCard title={tagged ? <AreaTag role={role}>{label}</AreaTag> : label} subtitle={`${STAT_YEAR}`}>
      {pyramid.loading
        ? <Spinner />
        : pyramid.rows.length > 0
          ? <PopulationPyramid data={pyramid.rows} scaleWith={beside} />
          : <p className="text-sm text-neutral-400">Ingen pyramiddata tillgänglig.</p>}
    </ProfileCard>
  );
}

// ── Profile ───────────────────────────────────────────────────────────────────

interface Props {
  selectedFeature:    { code: string; label: string } | null;
  /** Second area (shift-click / Jämför). Every section then shows both areas. */
  comparisonFeature?: { code: string; label: string } | null;
  adminLevel:         AdminLevel;
}

/**
 * The deep dive for one area: key stats against the mean, percentile radar,
 * election result, population trend and age pyramid. The selection panel
 * next to the map keeps only the numbers.
 */
export function FeatureProfile({ selectedFeature, comparisonFeature = null, adminLevel }: Props) {
  const primary = useAreaStats(selectedFeature,   adminLevel, STAT_YEAR);
  const comp    = useAreaStats(comparisonFeature, adminLevel, STAT_YEAR);

  const spark       = usePopulationSparkline(selectedFeature,   adminLevel);
  const compSpark   = usePopulationSparkline(comparisonFeature, adminLevel);
  const votes       = useRiksdagsvalVotes(selectedFeature,   adminLevel);
  const compVotes   = useRiksdagsvalVotes(comparisonFeature, adminLevel);
  const pyramid     = useAgePyramid(selectedFeature,   adminLevel, STAT_YEAR);
  const compPyramid = useAgePyramid(comparisonFeature, adminLevel, STAT_YEAR);

  if (!selectedFeature) {
    return (
      <div className="flex items-center justify-center h-full text-neutral-400 text-sm italic">
        {adminLevel === 'Country'
          ? 'Klicka på kartan för att se profil.'
          : 'Klicka på ett område på kartan, eller sök i panelen till höger.'}
      </div>
    );
  }

  const code        = selectedFeature.code;
  const isComparing = !!comparisonFeature;
  const compCode    = comparisonFeature?.code ?? '';

  const population   = toStatVal(primary.population, code);
  const income       = toStatVal(primary.income,     code);
  const age          = toStatVal(primary.age,        code);
  const employment   = toStatVal(primary.employment, code);
  const utlandsk     = toStatVal(primary.foreignBg,  code);

  const stats         = toPanelStats(primary, code);
  const compStats     = comparisonFeature ? toPanelStats(comp, compCode) : null;
  const radarAxes     = buildRadarAxes(stats);
  const compRadarAxes = buildRadarAxes(compStats);
  const showRadar     = !primary.loading && radarAxes.length >= 3;
  const showElection  = ELECTION_LEVELS.includes(adminLevel);

  const meanLabel = MEAN_LABEL[adminLevel];
  const comparingTrend = isComparing && !compSpark.loading && compSpark.points.length >= 2;
  const trendStart     = spark.points[0]?.year;
  const trendFirst     = spark.points[0]?.value ?? 0;
  const trendLast      = spark.points[spark.points.length - 1]?.value ?? 0;
  const trendSubtitle  = spark.points.length < 2 || trendFirst === 0
    ? 'Vart fjärde år sedan 2000'
    : comparingTrend
      ? `Index, ${trendStart} = 100`
      : `${formatSigned((trendLast - trendFirst) / trendFirst * 100, 1)} % sedan ${trendStart}`;

  const heading = (label: string) => (
    <h2 className="text-xl font-bold text-neutral-900 truncate">{label}</h2>
  );

  return (
    <div className="max-w-3xl mx-auto px-6 py-6 space-y-8">
      {/* Area heading */}
      <div className="flex items-center gap-3 flex-wrap">
        <span className={`inline-block text-2xs font-semibold px-2 py-0.5 rounded-full flex-shrink-0 ${LEVEL_BADGE[adminLevel]}`}>
          {LEVEL_LABELS[adminLevel]}
        </span>
        {isComparing ? (
          <>
            <AreaTag role="primary">{heading(selectedFeature.label)}</AreaTag>
            <span className="text-neutral-300 text-sm">vs</span>
            <AreaTag role="comparison">{heading(comparisonFeature!.label)}</AreaTag>
          </>
        ) : heading(selectedFeature.label)}
      </div>

      <ProfileSection title={`Nyckeltal ${STAT_YEAR}`}>
        {primary.loading ? (
          <Spinner />
        ) : isComparing ? (
          <div className="grid grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] gap-3">
            <StatCompareMini label="Befolkning" unit={primary.population?.unit ?? ''} a={population?.value ?? null} b={valueOf(comp.population, compCode)} bLoading={comp.loading} />
            {income     && <StatCompareMini label="Medianinkomst"     unit={primary.income?.unit     ?? ''} a={income.value}     b={valueOf(comp.income,     compCode)} bLoading={comp.loading} />}
            {age        && <StatCompareMini label="Medelålder"        unit={primary.age?.unit        ?? ''} a={age.value}        b={valueOf(comp.age,        compCode)} bLoading={comp.loading} />}
            {employment && <StatCompareMini label="Sysselsättning"    unit={primary.employment?.unit ?? ''} a={employment.value} b={valueOf(comp.employment, compCode)} bLoading={comp.loading} />}
            {utlandsk   && <StatCompareMini label="Utländsk bakgrund" unit={primary.foreignBg?.unit  ?? ''} a={utlandsk.value}   b={valueOf(comp.foreignBg,  compCode)} bLoading={comp.loading} />}
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] gap-3">
            <StatMini label="Befolkning"        value={population?.value ?? null} mean={population?.mean ?? null} unit={primary.population?.unit ?? ''} meanLabel={meanLabel} />
            {income     && <StatMini label="Medianinkomst"     value={income.value}     mean={income.mean}     unit={primary.income?.unit     ?? ''} meanLabel={meanLabel} />}
            {age        && <StatMini label="Medelålder"        value={age.value}        mean={age.mean}        unit={primary.age?.unit        ?? ''} meanLabel={meanLabel} />}
            {employment && <StatMini label="Sysselsättning"    value={employment.value} mean={employment.mean} unit={primary.employment?.unit ?? ''} meanLabel={meanLabel} />}
            {utlandsk   && <StatMini label="Utländsk bakgrund" value={utlandsk.value}   mean={utlandsk.mean}   unit={primary.foreignBg?.unit  ?? ''} meanLabel={meanLabel} />}
          </div>
        )}
      </ProfileSection>

      {(showRadar || showElection) && (
        <ProfileSection title="Profil">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {showRadar && (
              <ProfileCard title="Percentiler" subtitle={`Jämfört med alla ${PEER_LABEL[adminLevel]}, ${STAT_YEAR}`}>
                <RadarChart
                  axes={radarAxes}
                  comparisonAxes={isComparing && compRadarAxes.length === radarAxes.length ? compRadarAxes : undefined}
                  name={selectedFeature.label}
                  comparisonName={comparisonFeature?.label}
                  peers={PEER_LABEL[adminLevel]}
                />
                {isComparing && compRadarAxes.length > 0 && (
                  <SeriesLegend primary={selectedFeature.label} comparison={comparisonFeature!.label} />
                )}
              </ProfileCard>
            )}
            {showElection && (
              <ProfileCard title={`Riksdagsval ${ELECTION_YEAR}`} subtitle="Andel av rösterna">
                {(votes.loading || (isComparing && compVotes.loading)) && <Spinner />}
                {!votes.loading && !isComparing && (
                  votes.votes
                    ? <ElectionDonut votes={votes.votes} />
                    : <p className="text-sm text-neutral-400">Ingen data tillgänglig.</p>
                )}
                {isComparing && !votes.loading && !compVotes.loading && (
                  <div className="space-y-3">
                    <div>
                      <AreaTag role="primary" className="text-2xs font-semibold text-neutral-700 mb-1">{selectedFeature.label}</AreaTag>
                      {votes.votes ? <ElectionDonut votes={votes.votes} /> : <p className="text-xs text-neutral-400">Ingen data</p>}
                    </div>
                    <div>
                      <AreaTag role="comparison" className="text-2xs font-semibold text-neutral-700 mb-1">{comparisonFeature!.label}</AreaTag>
                      {compVotes.votes ? <ElectionDonut votes={compVotes.votes} /> : <p className="text-xs text-neutral-400">Ingen data</p>}
                    </div>
                  </div>
                )}
              </ProfileCard>
            )}
          </div>
        </ProfileSection>
      )}

      {SPARKLINE_LEVELS.includes(adminLevel) && (
        <ProfileSection title="Befolkningstrend">
          <ProfileCard title="Folkmängd" subtitle={trendSubtitle}>
            {(spark.loading || (isComparing && compSpark.loading)) && <Spinner />}
            {!spark.loading && spark.points.length >= 2 && (
              <>
                <Sparkline
                  data={spark.points}
                  comparisonData={comparingTrend ? compSpark.points : undefined}
                  name={selectedFeature.label}
                  comparisonName={comparisonFeature?.label}
                />
                {comparingTrend && (
                  <SeriesLegend primary={selectedFeature.label} comparison={comparisonFeature!.label} />
                )}
              </>
            )}
            {!spark.loading && spark.points.length < 2 && (
              <p className="text-sm text-neutral-400">Ingen data tillgänglig.</p>
            )}
          </ProfileCard>
        </ProfileSection>
      )}

      {PYRAMID_LEVELS.includes(adminLevel) && (
        <ProfileSection title="Ålderspyramid">
          <div className={isComparing ? 'grid grid-cols-1 md:grid-cols-2 gap-4' : undefined}>
            <PyramidCard role="primary" label={selectedFeature.label} tagged={isComparing} pyramid={pyramid} beside={isComparing ? compPyramid.rows : undefined} />
            {isComparing && (
              <PyramidCard role="comparison" label={comparisonFeature!.label} tagged pyramid={compPyramid} beside={pyramid.rows} />
            )}
          </div>
        </ProfileSection>
      )}
    </div>
  );
}

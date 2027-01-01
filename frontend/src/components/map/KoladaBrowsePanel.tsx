import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Info, Plus, Search, X } from 'lucide-react';
import { SectionLabel } from '@/components/ui/SectionLabel';
import { Button } from '@/components/ui/button';
import { LevelBadge } from '@/components/ui/LevelBadge';
import { LEVEL_LABELS } from '@/datasets/adminLevels';
import type { AdminLevel } from '@/datasets/types';
import type { KoladaDescriptorConfig } from '@/datasets/kolada/factory';
import { describeYears, extractUnit, stripUnit, makeKoladaDescriptorFromMeta, municipalityTypeToLevels } from '@/datasets/kolada/factory';
import { getKoladaKpiCatalog } from '@/datasets/kolada/catalogCache';
import type { KoladaKpiMeta } from '@/datasets/kolada/api';
import { getKoladaPresets } from '@/datasets/registry';
import { formatNumber } from '@/utils/format';

/**
 * The Kolada catalogue, as a column that opens beside the sidebar: the reader looks
 * for an indicator by words, or goes into one of Kolada's subject areas, and adds it.
 * It lists what the level on screen has; there is no filter to set. The map is
 * not covered, so an indicator that is added is seen at once, on the map and in the
 * sidebar's Egna, and the column stays for the next one. Below `xl` there is no room
 * for a column beside the stage and it lies over the page instead.
 */

// KPI id → the dataset that already shows it. Derived once from the static registry.
const PRESETS = getKoladaPresets();

/** How many results are listed at first, and how many more "Visa fler" adds. */
const PAGE = 40;

// ── The catalogue, ready to search ────────────────────────────────────────────

interface Indicator {
  meta:        KoladaKpiMeta;
  kpiId:       string;
  title:       string;
  unit:        string;
  levels:      AdminLevel[];
  area:        string;
  description: string;
  /** Lower case, for the search: the name, and everything that is searched. */
  name:        string;
  text:        string;
}

const collator = new Intl.Collator('sv');

let indicators: Promise<Indicator[]> | null = null;

/** Every indicator in the catalogue, by name. Worked out once; a failed fetch is tried again next time. */
function getIndicators(): Promise<Indicator[]> {
  indicators ??= getKoladaKpiCatalog()
    .then(catalog => catalog
      .map((kpi): Indicator => {
        const title = stripUnit(kpi.title);
        return {
          meta: kpi,
          kpiId: kpi.id,
          title,
          unit:        extractUnit(kpi.title),
          levels:      municipalityTypeToLevels(kpi.municipality_type),
          area:        kpi.operating_area,
          description: kpi.description,
          name:        title.toLowerCase(),
          text:        `${kpi.title} ${kpi.description} ${kpi.id}`.toLowerCase(),
        };
      })
      .sort((a, b) => collator.compare(a.title, b.title)))
    .catch(err => {
      indicators = null;
      throw err;
    });
  return indicators;
}

/**
 * The indicators that have every word of the query in their name, description or id,
 * in the area asked for. Those with the words in the name come first, and first of
 * all those whose name begins with the query.
 */
function find(all: Indicator[], query: string, area: string | null): Indicator[] {
  const q     = query.trim().toLowerCase();
  const words = q.split(/\s+/).filter(Boolean);
  const rank  = (i: Indicator) => i.name.startsWith(q) ? 0 : words.every(w => i.name.includes(w)) ? 1 : 2;
  return all
    .filter(i => (!area || i.area === area) && words.every(w => i.text.includes(w)))
    .map(indicator => ({ indicator, rank: rank(indicator) }))
    .sort((a, b) => a.rank - b.rank)   // stable: within a rank they stay by name
    .map(r => r.indicator);
}

/** "2015–2026", or the years per level where they differ. Empty until Kolada has answered. */
function years(cfg: KoladaDescriptorConfig): string {
  if (!cfg.yearsByLevel) { return ''; }
  const levels = cfg.supportedLevels.map(level => ({ level, years: describeYears(cfg.yearsByLevel?.[level] ?? []) }));
  if (levels.every(l => l.years === levels[0].years)) { return levels[0].years; }
  return levels.map(l => `${LEVEL_LABELS[l.level].toLowerCase()} ${l.years}`).join(' · ');
}

// ── One indicator ─────────────────────────────────────────────────────────────

interface IndicatorRowProps {
  kpiId:        string;
  title:        string;
  unit:         string;
  levels:       AdminLevel[];
  /** Left out where the list is one area's. */
  area?:        string;
  years?:       string;
  description:  string;
  /** Not added, added by the reader, or one of the datasets the app comes with. */
  state:        'none' | 'added' | 'preset';
  /** It is the dataset on screen. */
  shown:        boolean;
  infoOpen:     boolean;
  onToggleInfo: () => void;
  /** The row was picked: show the indicator, adding it first if it is not there. */
  onPick:       () => void;
  onRemove:     () => void;
}

function IndicatorRow({
  kpiId, title, unit, levels, area, years: span, description, state, shown, infoOpen, onToggleInfo, onPick, onRemove,
}: IndicatorRowProps) {
  return (
    <li className={`relative border-b border-neutral-100 transition-colors ${shown ? 'bg-brand-50' : 'hover:bg-neutral-50'}`}>
      <button onClick={onPick} title={state === 'none' ? 'Lägg till och visa' : 'Visa'} className="w-full text-left pl-10 pr-10 py-2.5">
        <span className={`block text-sm leading-snug ${shown ? 'text-brand-700 font-semibold' : 'text-neutral-800'}`}>{title}</span>
        <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-2xs text-neutral-500">
          {levels.map(level => <LevelBadge key={level} level={level} />)}
          {unit && <span>{unit}</span>}
          {span && <span className="tabular-nums">{span}</span>}
          {area && <span className="text-neutral-400">{area}</span>}
          {state === 'preset' && <span className="italic text-neutral-400">ingår redan</span>}
        </span>
      </button>

      {/* What a pick does, at the row's edge: add it, or (added) the way to take it away. */}
      {state === 'added' ? (
        <Button variant="ghost" size="icon-sm"
          onClick={onRemove}
          title="Ta bort"
          aria-label={`Ta bort ${title}`}
          className="group/remove absolute left-2 top-2 text-brand-600 hover:text-danger-500 hover:bg-danger-50"
        >
          <Check className="w-3.5 h-3.5 group-hover/remove:hidden" />
          <X className="w-3.5 h-3.5 hidden group-hover/remove:block" />
        </Button>
      ) : (
        <span className="absolute left-2 top-2 w-6 h-6 flex items-center justify-center pointer-events-none text-neutral-400" aria-hidden>
          {state === 'none' ? <Plus className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5" />}
        </span>
      )}

      <Button variant="ghost" size="icon-sm"
          onClick={onToggleInfo}
          active={infoOpen}
          aria-expanded={infoOpen}
          title="Vad indikatorn mäter"
          aria-label={`Vad ${title} mäter`}
          className="absolute right-2 top-2 text-neutral-400"
        >
          <Info className="w-3.5 h-3.5" />
      </Button>
      {infoOpen && (
        <p className="pl-10 pr-4 pb-3 text-xs leading-relaxed text-neutral-500">
          {description} <span className="font-mono text-2xs text-neutral-400">{kpiId}</span>
        </p>
      )}
    </li>
  );
}

// ── The column ────────────────────────────────────────────────────────────────

/** The levels Kolada has figures for, as the column's sentences name them. */
const LEVEL_NOUN: Partial<Record<AdminLevel, string>> = { Region: 'länsnivå', Municipality: 'kommunnivå' };

interface KoladaBrowsePanelProps {
  open:              boolean;
  onClose:           () => void;
  pinnedConfigs:     KoladaDescriptorConfig[];
  /** The level on screen: the catalogue lists the indicators it has. */
  selectedLevel:     AdminLevel;
  /** The dataset on screen, which picking an indicator changes. */
  selectedDatasetId: string | null;
  /** Adds an indicator and shows it. */
  onPin:             (cfg: KoladaDescriptorConfig) => void;
  onUnpin:           (kpiId: string) => void;
  /** Shows a dataset that is already there. */
  onShow:            (datasetId: string) => void;
}

/** Mounted only while open, so that every opening starts from an empty search. */
export function KoladaBrowsePanel(props: KoladaBrowsePanelProps) {
  return props.open ? <Catalogue {...props} /> : null;
}

function Catalogue({
  onClose, pinnedConfigs, selectedLevel, selectedDatasetId, onPin, onUnpin, onShow,
}: KoladaBrowsePanelProps) {
  const [catalogue,   setCatalogue]   = useState<Indicator[] | null>(null);
  const [failed,      setFailed]      = useState(false);
  const [attempt,     setAttempt]     = useState(0);
  const [query,       setQuery]       = useState('');
  /** The area the reader has gone into: the list, and the search, are that area's. */
  const [area,        setArea]        = useState<string | null>(null);
  const [listed,      setListed]      = useState(PAGE);
  /** The indicators only the other level has are listed too. */
  const [otherOpen,   setOtherOpen]   = useState(false);
  const [otherListed, setOtherListed] = useState(PAGE);
  const [infoOpen,    setInfoOpen]    = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const bodyRef  = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let current = true;
    getIndicators()
      .then(all => { if (current) { setCatalogue(all); } })
      .catch(() => { if (current) { setFailed(true); } });
    return () => { current = false; };
  }, [attempt]);

  useEffect(() => { inputRef.current?.focus(); }, []);

  // Escape closes it and nothing else: the page's own Escape goes up a level.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') { return; }
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  // Kolada has figures for counties and municipalities. At one of those levels the
  // column lists what that level has, as the sidebar does, with nothing to set. What
  // only the other level has is kept apart, after the list, for the reader who did
  // not find it here. At any other level everything is listed.
  const here  = selectedLevel === 'Region' || selectedLevel === 'Municipality' ? selectedLevel : null;
  const other = here === 'Region' ? 'Municipality' : here === 'Municipality' ? 'Region' : null;

  // A new search starts at the top, with the first page.
  useEffect(() => {
    setListed(PAGE);
    setOtherListed(PAGE);
    setOtherOpen(false);
    bodyRef.current?.scrollTo(0, 0);
  }, [query, area, here]);

  const searching = query.trim().length > 0 || area !== null;
  const { matches, elsewhere } = useMemo(() => {
    if (!catalogue || !searching) { return { matches: [], elsewhere: [] }; }
    const all = find(catalogue, query, area);
    if (!here) { return { matches: all, elsewhere: [] }; }
    return {
      matches:   all.filter(i => i.levels.includes(here)),
      elsewhere: all.filter(i => !i.levels.includes(here)),
    };
  }, [catalogue, searching, query, area, here]);
  const nothing = searching && matches.length === 0 && elsewhere.length === 0;
  // With nothing in this area: how many there are in all of them.
  const inAllAreas = useMemo(
    () => (catalogue && nothing && area ? find(catalogue, query, null).length : 0),
    [catalogue, nothing, area, query],
  );

  const areas = useMemo(() => {
    const counts = new Map<string, number>();
    for (const i of catalogue ?? []) {
      if (!here || i.levels.includes(here)) { counts.set(i.area, (counts.get(i.area) ?? 0) + 1); }
    }
    return [...counts].sort(([a], [b]) => collator.compare(a, b));
  }, [catalogue, here]);

  const pinned = useMemo(() => new Map(pinnedConfigs.map(c => [c.kpiId, c])), [pinnedConfigs]);

  const toggleInfo = (kpiId: string) => setInfoOpen(open => (open === kpiId ? null : kpiId));

  // One the reader has added is marked where it turns up, with its own levels and years.
  // The list of what has been added, and taking one away, is the sidebar's Egna.
  const resultRow = (i: Indicator) => {
    const cfg    = pinned.get(i.kpiId);
    const preset = PRESETS.get(i.kpiId);
    const id     = preset ?? `kolada-${i.kpiId}`;
    return (
      <IndicatorRow
        key={i.kpiId}
        kpiId={i.kpiId}
        title={i.title}
        unit={i.unit}
        levels={cfg?.supportedLevels ?? i.levels}
        area={area ? undefined : i.area}
        years={cfg && years(cfg)}
        description={i.description}
        state={preset ? 'preset' : cfg ? 'added' : 'none'}
        shown={id === selectedDatasetId}
        infoOpen={infoOpen === i.kpiId}
        onToggleInfo={() => toggleInfo(i.kpiId)}
        onPick={() => (preset || cfg ? onShow(id) : onPin(makeKoladaDescriptorFromMeta(i.meta)))}
        onRemove={() => onUnpin(i.kpiId)}
      />
    );
  };

  const count = (listedNow: number, total: number) => (total > listedNow
    ? `${formatNumber(listedNow)} av ${formatNumber(total)}`
    : `${formatNumber(total)} ${total === 1 ? 'träff' : 'träffar'}`);

  return (
    <>
      {/* Below xl the column lies over the page: the rest is dimmed, and a click there closes it. */}
      <div className="xl:hidden fixed inset-0 z-40 bg-black/30" onClick={onClose} />

      <aside
        aria-label="Lägg till från Kolada"
        className={[
          'fixed inset-y-0 left-0 z-50 w-full sm:w-96 shadow-xl',
          'xl:relative xl:inset-auto xl:z-auto xl:w-80 2xl:w-96 xl:flex-shrink-0 xl:[box-shadow:4px_0_12px_rgba(0,0,0,0.06)]',
          'flex flex-col bg-background border-r border-neutral-200 animate-in fade-in duration-150',
        ].join(' ')}
      >
        {/* Header */}
        <div className="h-11 flex items-center justify-between pl-4 pr-2 border-b border-neutral-200 flex-shrink-0">
          <h2 className="text-sm font-semibold text-neutral-800">Lägg till från Kolada</h2>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Stäng" className="text-neutral-400">
            <X className="w-4 h-4" />
          </Button>
        </div>

        {/* Search, what is listed, and where in the areas the reader is */}
        <div className="px-4 pt-3 pb-2.5 border-b border-neutral-100 flex-shrink-0">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-neutral-400 pointer-events-none" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder={area
                ? `Sök i ${area}…`
                : catalogue ? `Sök bland ${formatNumber(catalogue.length)} indikatorer…` : 'Sök indikator…'}
              className="w-full pl-8 pr-8 py-2 text-sm bg-background border border-neutral-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-400 placeholder:text-neutral-400"
            />
            {query && (
              <Button variant="ghost" size="icon-sm"
                tabIndex={-1}
                aria-label="Rensa sökningen"
                onClick={() => { setQuery(''); inputRef.current?.focus(); }}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-neutral-400"
              >
                <X className="w-3.5 h-3.5" />
              </Button>
            )}
          </div>

          <p className="mt-2.5 text-2xs leading-relaxed text-neutral-500">
            {here
              ? `Här visas indikatorer som finns på ${LEVEL_NOUN[here]}.`
              : 'Kolada har siffror för län och kommuner. En indikator som läggs till visas på en av de nivåerna.'}
          </p>

          {/* Going into an area is a step down, with the way back: the page's breadcrumb, in small. */}
          {area && (
            <div className="mt-2 flex items-center gap-1 min-w-0 text-xs">
              <button onClick={() => setArea(null)} className="text-brand-600 hover:text-brand-800 transition-colors whitespace-nowrap">
                Områden
              </button>
              <span className="text-neutral-300 mx-0.5">›</span>
              <span className="text-neutral-700 font-medium truncate" title={area}>{area}</span>
            </div>
          )}
        </div>

        {/* Body */}
        <div ref={bodyRef} className="flex-1 overflow-y-auto min-h-0">

          {!catalogue && !failed && (
            <p className="px-4 py-10 text-center text-sm text-neutral-400">Hämtar katalogen från Kolada…</p>
          )}

          {failed && !catalogue && (
            <div className="px-4 py-10 text-center">
              <p className="text-sm text-danger-400">Katalogen kunde inte hämtas.</p>
              <Button size="sm" className="mt-3" onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>
                Försök igen
              </Button>
            </div>
          )}

          {/* Nothing asked for yet: Kolada's areas to look in. */}
          {catalogue && !searching && (
            <section>
              <div className="px-4 pt-3 pb-1">
                <SectionLabel className="font-bold">Områden</SectionLabel>
              </div>
              <ul>
                {areas.map(([name, total]) => (
                  <li key={name} className="border-b border-neutral-100">
                    <button
                      onClick={() => setArea(name)}
                      className="w-full flex items-baseline justify-between gap-3 px-4 py-1.5 text-left text-sm text-neutral-600 hover:bg-neutral-50 hover:text-neutral-900 transition-colors"
                    >
                      <span>{name}</span>
                      <span className="text-2xs text-neutral-400 tabular-nums">{formatNumber(total)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {catalogue && nothing && (
            <div className="px-4 py-8 text-center text-sm text-neutral-400">
              <p>Inga indikatorer matchade{area ? ' i det här området' : ''}.</p>
              {inAllAreas > 0 && (
                <Button size="sm" className="mt-3" onClick={() => setArea(null)}>
                  Sök i alla områden ({formatNumber(inAllAreas)})
                </Button>
              )}
            </div>
          )}

          {matches.length > 0 && (
            <section>
              <div className="px-4 pt-3 pb-1 flex items-baseline justify-between">
                <SectionLabel className="font-bold">Indikatorer</SectionLabel>
                <span className="text-2xs text-neutral-500 tabular-nums">{count(listed, matches.length)}</span>
              </div>
              <ul>{matches.slice(0, listed).map(resultRow)}</ul>
              {matches.length > listed && (
                <div className="px-4 py-3 text-center">
                  <Button size="sm" onClick={() => setListed(n => n + PAGE)}>Visa fler</Button>
                </div>
              )}
            </section>
          )}

          {/* What only the other level has: after the list, and open at once when the list is empty. */}
          {here && other && elsewhere.length > 0 && (
            <section>
              {matches.length === 0 && (
                <p className="px-4 pt-6 pb-2 text-center text-sm text-neutral-400">Inget på {LEVEL_NOUN[here]}.</p>
              )}
              {matches.length > 0 && !otherOpen ? (
                <Button variant="ghost" size="md"
                  onClick={() => setOtherOpen(true)}
                  aria-expanded={false}
                  className="w-full justify-between rounded-none px-4"
                >
                  {formatNumber(elsewhere.length)} till finns bara på {LEVEL_NOUN[other]}
                  <ChevronDown className="w-3.5 h-3.5" />
                </Button>
              ) : (
                <>
                  <div className="px-4 pt-3 pb-1 flex items-baseline justify-between">
                    <SectionLabel className="font-bold">Bara på {LEVEL_NOUN[other]}</SectionLabel>
                    <span className="text-2xs text-neutral-500 tabular-nums">{count(otherListed, elsewhere.length)}</span>
                  </div>
                  <p className="px-4 pb-2 text-2xs text-neutral-500">
                    Väljer du en av dem byter sidan till nivån {LEVEL_LABELS[other]}.
                  </p>
                  <ul>{elsewhere.slice(0, otherListed).map(resultRow)}</ul>
                  {elsewhere.length > otherListed && (
                    <div className="px-4 py-3 text-center">
                      <Button size="sm" onClick={() => setOtherListed(n => n + PAGE)}>Visa fler</Button>
                    </div>
                  )}
                </>
              )}
            </section>
          )}

        </div>
      </aside>
    </>
  );
}

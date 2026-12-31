import { Fragment, useEffect, useState } from 'react';
import { CircleHelp, Moon, Sun } from 'lucide-react';
import { isDark, toggleDarkMode } from '@/theme';
import type { AdminLevel, DatasetDescriptor, SelectedFeature, ViewType } from '@/datasets/types';
import { PARTY_CODES, PARTY_LABELS } from '@/datasets/parties';
import { Button } from '@/components/ui/button';
import { Dropdown } from '@/components/ui/Dropdown';
import { SectionLabel } from '@/components/ui/SectionLabel';
import type { PageData } from '@/hooks/usePageData';
import type { ViewState } from '@/hooks/useViewState';

const ALL_VIEWS: { key: ViewType; label: string }[] = [
  { key: 'map',     label: 'Karta'   },
  { key: 'chart',   label: 'Diagram' },
  { key: 'table',   label: 'Tabell'  },
  { key: 'profile', label: 'Profil'  },
];

const SHORTCUTS = [
  ['Klick',                    'Välj område'],
  ['Skift + klick',            'Jämför med det valda området'],
  ['Dubbelklick på delområde', 'Gå ner en nivå'],
  ['Esc',                      'Gå upp en nivå, eller avmarkera'],
  ['Skift + Enter i sökfältet', 'Lägg till träffen som jämförelse'],
  ['Reglaget År',              'Byt år utan att tappa urvalet'],
];

interface Props {
  level:                  AdminLevel;
  descriptor:             DatasetDescriptor | null;
  view:                   ViewState;
  data:                   PageData;
  activeParty:            string | null;
  onPartyChange:          (party: string | null) => void;
  desktopSidebarOpen:     boolean;
  onToggleDesktopSidebar: () => void;
  onToggleMobileSidebar:  () => void;
  isPanelOpen:            boolean;
  onTogglePanel:          () => void;
  selectedFeature:        SelectedFeature | null;
  comparisonFeature:      SelectedFeature | null;
  /** Urval: whether the areas are narrowed by ranges, or null where there is nothing to narrow. */
  urvalOn:                boolean | null;
  onToggleUrval:          () => void;
}

/** The bar across the top: the menu toggle, the view tabs, and what acts on the whole view. */
export function Toolbar({
  level, descriptor, view, data, activeParty, onPartyChange,
  desktopSidebarOpen, onToggleDesktopSidebar, onToggleMobileSidebar,
  isPanelOpen, onTogglePanel, selectedFeature, comparisonFeature, urvalOn, onToggleUrval,
}: Props) {
  const { activeView, setActiveView, activeChartType, availableViews, bivariateMode, setBivariateMode } = view;
  const { scalarResult, electionResult } = data;
  const showBivariate = activeView === 'map' && !!scalarResult && !electionResult;

  return (
    <div className="flex items-stretch h-11 border-b border-neutral-200 px-3 bg-background flex-shrink-0">
      {/* Hamburger — below md only */}
      <Button variant="ghost" size="icon"
        onClick={onToggleMobileSidebar}
        aria-label="Öppna meny"
        className="md:hidden self-center mr-1"
      >
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
        </svg>
      </Button>

      {/* Sidebar toggle — md+ only */}
      <Button variant="outline" size="sm"
        onClick={onToggleDesktopSidebar}
        title={desktopSidebarOpen ? 'Dölj meny' : 'Visa meny'}
        active={desktopSidebarOpen} aria-pressed={desktopSidebarOpen} className="hidden md:inline-flex self-center mr-2"
      >
        <svg className="w-3.5 h-3.5 flex-shrink-0" fill="none" viewBox="0 0 16 16" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
          <rect x="1.5" y="1.5" width="13" height="13" rx="1.5" />
          <line x1="5.5" y1="1.5" x2="5.5" y2="14.5" />
        </svg>
        <span className="hidden lg:inline">Meny</span>
      </Button>

      {/* View tabs. The one part of the bar that gives way: on a narrow screen it
          scrolls sideways, and the controls to its right stay on screen. */}
      <div className="flex items-stretch min-w-0 overflow-x-auto overflow-y-hidden no-scrollbar">
      {ALL_VIEWS.map(({ key, label }, index) => {
        const supported = (key === 'profile' && level !== 'Country') || availableViews.includes(key);
        return (
          <Fragment key={key}>
            {index > 0 && <span className="h-4 w-px bg-neutral-200 self-center flex-shrink-0" />}
            <button
              onClick={() => { if (supported) { setActiveView(key); } }}
              disabled={!supported}
              className={[
                'px-2 sm:px-3 text-sm font-medium transition-colors border-b-2 whitespace-nowrap',
                !supported
                  ? 'text-neutral-300 border-transparent cursor-not-allowed'
                  : activeView === key
                    ? 'text-brand-600 border-brand-500'
                    : 'text-neutral-500 border-transparent hover:text-neutral-800 hover:border-neutral-300',
              ].join(' ')}
            >
              {label}
            </button>
          </Fragment>
        );
      })}
      </div>

      {/* Spacer */}
      <div className="flex-1" />

      {/* Source attribution */}
      {descriptor?.source && (
        <span className="hidden lg:flex flex-shrink-0 items-center self-center mr-2 px-2 py-0.5 rounded bg-neutral-100 text-2xs text-neutral-500 whitespace-nowrap">
          Källa: {descriptor.sourceByLevel?.[level] ?? descriptor.source}
        </span>
      )}

      {/* Party selector */}
      {electionResult && (activeView === 'map' || activeChartType === 'party-ranking') && (
        <div className="flex flex-shrink-0 items-center gap-2 self-center pl-2 sm:pl-3 border-l border-neutral-200">
          <SectionLabel className="hidden lg:inline">Parti</SectionLabel>
          <Dropdown
            inputSize="sm"
            value={activeParty ?? ''}
            onChange={val => onPartyChange(val || null)}
            options={[
              { value: '', label: 'Vinnare' },
              ...PARTY_CODES.map(p => ({ value: p, label: PARTY_LABELS[p] ?? p })),
            ]}
          />
        </div>
      )}

      {/* What is laid over the dataset: an urval of the areas, a second variable on the map */}
      {(urvalOn !== null || showBivariate) && (
        <div className="flex flex-shrink-0 items-center gap-2 self-center pl-2 sm:pl-3 border-l border-neutral-200">
          {urvalOn !== null && (
            <Button variant="outline" size="sm"
              onClick={onToggleUrval}
              title={urvalOn ? 'Visa alla områden' : 'Visa bara områden inom ett intervall, i ett eller flera dataset'}
              active={urvalOn} aria-pressed={urvalOn}
            >
              Urval
            </Button>
          )}
          {showBivariate && (
            <Button variant="outline" size="sm"
              onClick={() => setBivariateMode(m => !m)}
              title={bivariateMode ? 'Visa en variabel' : 'Visa två variabler på kartan (bivariat)'}
              active={bivariateMode} aria-pressed={bivariateMode} className="hidden md:inline-flex gap-1 data-[active]:bg-alt-50 data-[active]:border-alt-200 data-[active]:text-alt-700"
            >
              Två variabler
            </Button>
          )}
        </div>
      )}

      <ShortcutsHelp />

      {/* Light or dark */}
      <Button variant="outline" size="icon"
        onClick={toggleDarkMode}
        aria-label={isDark ? 'Byt till ljust läge' : 'Byt till mörkt läge'}
        title={isDark ? 'Ljust läge' : 'Mörkt läge'}
        className="self-center flex-shrink-0 ml-2"
      >
        {isDark ? <Sun className="w-4 h-4" strokeWidth={1.75} /> : <Moon className="w-4 h-4" strokeWidth={1.75} />}
      </Button>

      {/* Panel toggle */}
      <Button variant="outline" size="sm"
        onClick={onTogglePanel}
        title={isPanelOpen ? 'Dölj panel' : 'Visa panel'}
        active={isPanelOpen} aria-pressed={isPanelOpen} className="self-center flex-shrink-0 ml-2 sm:ml-3"
      >
        <svg className="w-3.5 h-3.5 flex-shrink-0" fill="none" viewBox="0 0 16 16" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
          <rect x="1.5" y="1.5" width="13" height="13" rx="1.5" />
          <line x1="10.5" y1="1.5" x2="10.5" y2="14.5" />
        </svg>
        <span className="hidden sm:inline">
          {isPanelOpen
            ? 'Panel'
            : selectedFeature
              ? comparisonFeature
                ? `${selectedFeature.label} +1`
                : selectedFeature.label
              : 'Panel'}
        </span>
      </Button>
    </div>
  );
}

/** Interaction help: mouse and keyboard gestures, so not on a phone. */
function ShortcutsHelp() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) { return; }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <div className="relative hidden sm:block flex-shrink-0 self-center ml-3">
      <Button variant="outline" size="icon"
        onClick={() => setOpen(o => !o)}
        aria-label="Så här navigerar du"
        aria-expanded={open}
        title="Så här navigerar du"
        active={open}
      >
        <CircleHelp className="w-4 h-4" strokeWidth={1.75} />
      </Button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-full mt-2 z-40 w-72 bg-background rounded-xl shadow-xl border border-neutral-200 p-3">
            <SectionLabel className="block mb-2">Så här navigerar du</SectionLabel>
            <dl className="space-y-1.5 text-xs">
              {SHORTCUTS.map(([key, what]) => (
                <div key={key} className="flex items-baseline gap-2">
                  <dt className="flex-shrink-0 font-mono text-2xs text-neutral-700 bg-neutral-100 rounded px-1.5 py-0.5 whitespace-nowrap">{key}</dt>
                  <dd className="text-neutral-500">{what}</dd>
                </div>
              ))}
            </dl>
          </div>
        </>
      )}
    </div>
  );
}

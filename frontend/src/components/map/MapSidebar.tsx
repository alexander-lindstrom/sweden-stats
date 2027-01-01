import { useEffect, useMemo, useRef, useState } from 'react';
import * as Accordion from '@radix-ui/react-accordion';
import { ChevronDown, Plus, X } from 'lucide-react';
import { SectionLabel } from '@/components/ui/SectionLabel';
import * as Switch from '@radix-ui/react-switch';
import type { BaseMapKey } from '@/components/map/BaseMaps';
import { ADMIN_LEVELS, LEVEL_LABELS } from '@/datasets/adminLevels';
import { getDatasetsForLevel } from '@/datasets/registry';
import type { AdminLevel, DatasetCategory, DatasetDescriptor } from '@/datasets/types';
import { DATASET_CATEGORY_LABELS, DATASET_CATEGORY_ORDER } from '@/datasets/types';
import { Button } from '@/components/ui/button';

interface MapSidebarProps {
  selectedLevel:      AdminLevel;
  onLevelChange:      (level: AdminLevel) => void;
  selectedDatasetId:  string | null;
  onDatasetChange:    (id: string) => void;
  /** The pointer has come to rest on a dataset, or focus has: it may be picked next. */
  onDatasetIntent?:   (id: string) => void;
  selectedBase:       BaseMapKey;
  onBaseChange:       (base: BaseMapKey) => void;
  onReset:            () => void;
  desktopOpen:        boolean;
  mobileOpen:         boolean;
  onMobileClose:      () => void;
  fillOpacity:        number;
  onFillOpacityChange: (value: number) => void;
  /** The datasets the reader has added (Kolada indicators), for the Egna section. */
  ownDatasets:        DatasetDescriptor[];
  /** Takes one away. Egna is where they are managed, whatever source they were added from. */
  onRemoveOwn:        (dataset: DatasetDescriptor) => void;
  /** Opens the catalogue to add one, or closes it. */
  onAddOwn:           () => void;
  addOwnOpen:         boolean;
}

const OWN_CATEGORY: DatasetCategory = 'egna';
/** A little longer than the accordion takes to open (tailwind.config: accordion-down). */
const SECTION_OPENS_MS = 250;

// ─── Shared accordion section ─────────────────────────────────────────────────

function SidebarItem({
  value,
  label,
  children,
  onDimBg = false,
}: {
  value: string;
  label: string;
  children: React.ReactNode;
  /** Use when the item sits on a bg-neutral-50 zone so hover is visible. */
  onDimBg?: boolean;
}) {
  return (
    <Accordion.Item value={value} className="border-b border-neutral-100">
      <Accordion.Header>
        <Accordion.Trigger
          className={[
            'group w-full flex items-center justify-between px-4 py-2.5 transition-colors',
            onDimBg ? 'hover:bg-neutral-100' : 'hover:bg-neutral-50',
          ].join(' ')}
        >
          <SectionLabel className="font-bold text-neutral-500 group-hover:text-neutral-700 transition-colors">
            {label}
          </SectionLabel>
          <ChevronDown
            className="w-3.5 h-3.5 text-neutral-400 flex-shrink-0 transition-transform duration-200 group-data-[state=open]:rotate-180"
            strokeWidth={2.5}
          />
        </Accordion.Trigger>
      </Accordion.Header>
      <Accordion.Content className="overflow-hidden data-[state=open]:animate-accordion-down data-[state=closed]:animate-accordion-up">
        <div className="pb-1">
          {children}
        </div>
      </Accordion.Content>
    </Accordion.Item>
  );
}

// ─── Nav item ─────────────────────────────────────────────────────────────────

// How long the pointer must rest on an item to count as interest in it, so that a
// sweep down the list starts no fetches.
const INTENT_MS = 120;
let intentTimer: number | undefined;

function intentProps(onIntent: (() => void) | undefined) {
  if (!onIntent) { return {}; }
  return {
    onPointerEnter: () => {
      window.clearTimeout(intentTimer);
      intentTimer = window.setTimeout(onIntent, INTENT_MS);
    },
    onPointerLeave: () => { window.clearTimeout(intentTimer); },
    onFocus:        onIntent,
  };
}

function NavItem({ active, onClick, onIntent, children }: {
  active:    boolean;
  onClick:   () => void;
  onIntent?: () => void;
  children:  React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      {...intentProps(onIntent)}
      className={[
        'w-full text-left py-2 pr-4 pl-3.5 text-sm transition-colors border-l-[3px]',
        active
          ? 'border-l-brand-500 bg-brand-50 text-brand-700 font-semibold'
          : 'border-l-transparent text-neutral-600 hover:bg-neutral-50 hover:text-neutral-900',
      ].join(' ')}
    >
      {children}
    </button>
  );
}

// ─── Dataset grouping helpers ─────────────────────────────────────────────────

type GroupEntry =
  | { kind: 'single'; ds: DatasetDescriptor }
  | { kind: 'group'; key: string; items: DatasetDescriptor[] };

function buildGroupOrder(datasets: DatasetDescriptor[]): GroupEntry[] {
  const order: GroupEntry[] = [];
  const seenGroups = new Map<string, DatasetDescriptor[]>();
  for (const ds of datasets) {
    if (!ds.group) {
      order.push({ kind: 'single', ds });
    } else if (!seenGroups.has(ds.group)) {
      const items: DatasetDescriptor[] = [ds];
      seenGroups.set(ds.group, items);
      order.push({ kind: 'group', key: ds.group, items });
    } else {
      seenGroups.get(ds.group)!.push(ds);
    }
  }
  return order;
}

function SegmentedControl({ items, selectedDatasetId, onDatasetChange, onDatasetIntent }: {
  items: DatasetDescriptor[];
  selectedDatasetId: string | null;
  onDatasetChange: (id: string) => void;
  onDatasetIntent?: (id: string) => void;
}) {
  return (
    <div className="flex gap-1">
      {items.map(ds => (
        <button
          key={ds.id}
          onClick={() => onDatasetChange(ds.id)}
          {...intentProps(onDatasetIntent && (() => onDatasetIntent(ds.id)))}
          className={[
            'flex-1 text-xs py-1 rounded-md text-center transition-colors font-medium',
            selectedDatasetId === ds.id
              ? 'bg-brand-500 text-primary-foreground'
              : 'bg-background text-neutral-500 border border-neutral-200 hover:bg-neutral-50',
          ].join(' ')}
        >
          {ds.shortLabel ?? ds.label}
        </button>
      ))}
    </div>
  );
}

function renderGroupEntry(
  entry: GroupEntry,
  selectedDatasetId: string | null,
  onDatasetChange: (id: string) => void,
  onDatasetIntent: ((id: string) => void) | undefined,
  categoryLabel: string,
) {
  if (entry.kind === 'single') {
    return (
      <li key={entry.ds.id} className="border-b border-neutral-100 last:border-0">
        <NavItem
          active={selectedDatasetId === entry.ds.id}
          onClick={() => onDatasetChange(entry.ds.id)}
          onIntent={onDatasetIntent && (() => onDatasetIntent(entry.ds.id))}
        >
          {entry.ds.label}
        </NavItem>
      </li>
    );
  }

  const { key, items } = entry;
  const isGroupActive = items.some(d => d.id === selectedDatasetId);
  const groupLabel = items.find(d => d.groupLabel)?.groupLabel ?? key;
  // What a click on the group's row selects.
  const groupTarget = (items.find(d => d.id === selectedDatasetId) ?? items[0]).id;

  // A group named like its category ("Val" inside VAL) would repeat the header;
  // render its sub-selector directly instead of a redundant nav row.
  if (groupLabel === categoryLabel) {
    return (
      <li key={key} className="border-b border-neutral-100 last:border-0 px-3.5 py-2.5">
        <SegmentedControl items={items} selectedDatasetId={selectedDatasetId} onDatasetChange={onDatasetChange} onDatasetIntent={onDatasetIntent} />
      </li>
    );
  }

  return (
    <li key={key} className="border-b border-neutral-100 last:border-0">
      <NavItem
        active={isGroupActive}
        onClick={() => onDatasetChange(groupTarget)}
        onIntent={onDatasetIntent && (() => onDatasetIntent(groupTarget))}
      >
        {groupLabel}
      </NavItem>
      {isGroupActive && (
        <div className="px-3.5 pb-2.5 pt-1">
          <SegmentedControl items={items} selectedDatasetId={selectedDatasetId} onDatasetChange={onDatasetChange} onDatasetIntent={onDatasetIntent} />
        </div>
      )}
    </li>
  );
}

// ─── Egna: what the reader has added ──────────────────────────────────────────

/**
 * The reader's own datasets that the level has, each with a way to take it away, and
 * the way to add one: what is added is found, and managed, where it was added. The
 * section is there at every level, also when empty.
 */
function OwnDatasets({ datasets, selectedDatasetId, onDatasetChange, onDatasetIntent, onRemove, onAdd, addOpen }: {
  datasets:          DatasetDescriptor[];
  selectedDatasetId: string | null;
  onDatasetChange:   (id: string) => void;
  onDatasetIntent?:  (id: string) => void;
  onRemove:          (dataset: DatasetDescriptor) => void;
  onAdd:             () => void;
  addOpen:           boolean;
}) {
  // The section is last in a list that scrolls: the one on screen is brought into
  // view, so an indicator just added is seen where it landed. After the section has
  // opened, if it was closed.
  const activeRow = useRef<HTMLLIElement>(null);
  const activeId  = datasets.some(d => d.id === selectedDatasetId) ? selectedDatasetId : null;
  useEffect(() => {
    if (!activeId) { return; }
    const timer = window.setTimeout(() => activeRow.current?.scrollIntoView({ block: 'nearest' }), SECTION_OPENS_MS);
    return () => window.clearTimeout(timer);
  }, [activeId]);

  return (
    <>
      <ul>
        {datasets.map(ds => (
          <li key={ds.id} ref={ds.id === activeId ? activeRow : undefined} className="group relative border-b border-neutral-100">
            <NavItem
              active={selectedDatasetId === ds.id}
              onClick={() => onDatasetChange(ds.id)}
              onIntent={onDatasetIntent && (() => onDatasetIntent(ds.id))}
            >
              {/* An indicator's name can be a whole survey question. */}
              <span className="line-clamp-3 pr-4" title={ds.label}>{ds.label}</span>
            </NavItem>
            {/* Shown on the row the pointer or the focus is on, and on the one on screen (which a touch screen can pick). */}
            <Button variant="ghost" size="icon-sm"
              onClick={() => onRemove(ds)}
              title="Ta bort"
              aria-label={`Ta bort ${ds.label}`}
              className={[
                'absolute right-1 top-1.5 text-neutral-400 hover:text-danger-400 hover:bg-danger-50',
                'group-hover:opacity-100 focus-visible:opacity-100',
                ds.id === activeId ? 'opacity-100' : 'opacity-0',
              ].join(' ')}
            >
              <X className="w-3.5 h-3.5" />
            </Button>
          </li>
        ))}
      </ul>
      <Button variant="ghost" size="sm" onClick={onAdd} active={addOpen} aria-expanded={addOpen} className="mx-2 my-1.5 hover:text-brand-600 hover:bg-brand-50">
        <Plus className="w-3.5 h-3.5" />
        Lägg till från Kolada
      </Button>
    </>
  );
}

// ─── Main sidebar ─────────────────────────────────────────────────────────────

export function MapSidebar({
  selectedLevel,
  onLevelChange,
  selectedDatasetId,
  onDatasetChange,
  onDatasetIntent,
  selectedBase,
  onBaseChange,
  onReset,
  desktopOpen,
  mobileOpen,
  onMobileClose,
  fillOpacity,
  onFillOpacityChange,
  ownDatasets,
  onRemoveOwn,
  onAddOwn,
  addOwnOpen,
}: MapSidebarProps) {
  // The reader's own datasets have a section to themselves, below the topics.
  const availableDatasets = useMemo(() => getDatasetsForLevel(selectedLevel), [selectedLevel]);
  const ownHere = useMemo(() => ownDatasets.filter(d => d.supportedLevels.includes(selectedLevel)), [ownDatasets, selectedLevel]);

  const { byCategory, orderedCats } = useMemo(() => {
    const map = new Map<string, DatasetDescriptor[]>();
    for (const ds of availableDatasets) {
      const cat = ds.category ?? 'other';
      if (!map.has(cat)) { map.set(cat, []); }
      map.get(cat)!.push(ds);
    }
    const ordered: string[] = [];
    for (const cat of DATASET_CATEGORY_ORDER) {
      if (map.has(cat)) { ordered.push(cat); }
    }
    for (const cat of map.keys()) {
      if (!ordered.includes(cat)) { ordered.push(cat); }
    }
    return { byCategory: map, orderedCats: ordered };
  }, [availableDatasets]);

  const activeCategory = ownHere.some(d => d.id === selectedDatasetId)
    ? OWN_CATEGORY
    : availableDatasets.find(d => d.id === selectedDatasetId)?.category;

  // Dataset accordion state — auto-opens the active category (Egna when an indicator is added)
  const [openDatasets, setOpenDatasets] = useState<string[]>(() =>
    activeCategory ? [activeCategory] : [],
  );
  useEffect(() => {
    if (!activeCategory) { return; }
    setOpenDatasets(prev => prev.includes(activeCategory) ? prev : [...prev, activeCategory]);
  }, [activeCategory]);

  // Settings accordion state (basemap) — starts closed
  const [openSettings, setOpenSettings] = useState<string[]>([]);

  return (
    <aside className={[
      desktopOpen
        ? 'md:relative md:inset-auto md:z-auto md:translate-x-0 md:w-52 md:flex-shrink-0 md:border-r md:border-neutral-200 md:bg-background md:flex md:flex-col md:[box-shadow:4px_0_12px_rgba(0,0,0,0.06)]'
        : 'md:hidden',
      'fixed top-11 bottom-0 left-0 z-30 w-1/2 border-r border-neutral-200 bg-background flex flex-col',
      'transition-transform duration-300 ease-out shadow-xl',
      mobileOpen ? 'translate-x-0' : '-translate-x-full',
    ].join(' ')}>

      {/* Wordmark */}
      <div className="h-11 hidden md:flex items-center px-4 border-b border-neutral-200 flex-shrink-0">
        <button
          onClick={onReset}
          className="flex items-center flex-1 hover:opacity-80 transition-opacity"
        >
          <span className="text-sm font-bold tracking-tight text-neutral-800">Riks</span>
          <span className="text-sm font-bold tracking-tight text-brand-600">kartan</span>
        </button>
        <Button variant="ghost" size="icon-sm"
          onClick={onMobileClose}
          aria-label="Stäng meny"
          className="md:hidden ml-2 text-xl leading-none text-neutral-400"
        >
          ×
        </Button>
      </div>

      {/* ── Zone 1: NIVÅ (fixed, always visible) ────────────────────────────── */}
      <div className="flex-shrink-0 bg-neutral-50 border-b-2 border-neutral-200">
        <div className="px-4 pt-3 pb-1">
          <SectionLabel className="font-bold">Nivå</SectionLabel>
        </div>
        <ul className="pb-1">
          {ADMIN_LEVELS.map(level => (
            <li key={level} className="border-b border-neutral-100 last:border-0">
              <NavItem active={selectedLevel === level} onClick={() => onLevelChange(level)}>
                {LEVEL_LABELS[level]}
              </NavItem>
            </li>
          ))}
        </ul>
      </div>

      {/* ── Zone 2: Datasets (scrollable) ───────────────────────────────────── */}
      <div className="flex-1 overflow-y-auto min-h-0">
        <Accordion.Root
          type="multiple"
          value={openDatasets}
          onValueChange={setOpenDatasets}
        >
          {orderedCats.map(cat => {
            const label = DATASET_CATEGORY_LABELS[cat as DatasetCategory] ?? cat;
            const entries = buildGroupOrder(byCategory.get(cat)!);
            return (
              <SidebarItem key={cat} value={cat} label={label}>
                <ul>
                  {entries.map(entry => renderGroupEntry(entry, selectedDatasetId, onDatasetChange, onDatasetIntent, label))}
                </ul>
              </SidebarItem>
            );
          })}
          <SidebarItem value={OWN_CATEGORY} label={DATASET_CATEGORY_LABELS[OWN_CATEGORY]}>
            <OwnDatasets
              datasets={ownHere}
              selectedDatasetId={selectedDatasetId}
              onDatasetChange={onDatasetChange}
              onDatasetIntent={onDatasetIntent}
              onRemove={onRemoveOwn}
              onAdd={onAddOwn}
              addOpen={addOwnOpen}
            />
          </SidebarItem>
        </Accordion.Root>
      </div>

      {/* ── Zone 3: Settings (fixed at bottom) ──────────────────────────────── */}
      <div className="flex-shrink-0 bg-neutral-50 border-t-2 border-neutral-200">
        <Accordion.Root
          type="multiple"
          value={openSettings}
          onValueChange={setOpenSettings}
        >
          <SidebarItem value="basemap" label="Bakgrundskarta" onDimBg>
            <div className="px-4 pt-1 pb-3 flex flex-col gap-3">
              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-sm text-neutral-700">Satellitbild</span>
                <Switch.Root
                  checked={selectedBase === 'Satellite'}
                  onCheckedChange={on => onBaseChange(on ? 'Satellite' : 'None')}
                  className="relative inline-flex h-5 w-9 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-150 ease-in-out focus:outline-none focus:ring-2 focus:ring-brand-500/30 data-[state=checked]:bg-brand-500 data-[state=unchecked]:bg-neutral-300"
                >
                  <Switch.Thumb className="pointer-events-none inline-block h-4 w-4 transform rounded-full bg-background shadow-sm ring-0 transition-transform duration-150 ease-in-out data-[state=checked]:translate-x-4 data-[state=unchecked]:translate-x-0" />
                </Switch.Root>
              </label>
              {selectedBase !== 'None' && (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs text-neutral-500">Datafyllnad</span>
                    <span className="text-xs font-medium text-neutral-700 tabular-nums">
                      {Math.round(fillOpacity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={Math.round(fillOpacity * 100)}
                    onChange={e => onFillOpacityChange(Number(e.target.value) / 100)}
                    className="w-full accent-brand-500"
                  />
                </div>
              )}
            </div>
          </SidebarItem>
        </Accordion.Root>
      </div>

    </aside>
  );
}

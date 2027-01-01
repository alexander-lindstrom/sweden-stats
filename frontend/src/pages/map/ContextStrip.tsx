import type { AdminLevel, DatasetDescriptor, SelectedFeature } from '@/datasets/types';
import { LEVEL_LABELS } from '@/datasets/adminLevels';
import { yearsAt } from '@/datasets/years';
import YearControl from '@/components/common/YearControl';
import type { NavigationState } from '@/hooks/useNavigationState';

interface Props {
  selectedFeature:  SelectedFeature | null;
  ancestors:        NavigationState['breadcrumbAncestors'];
  /** The breadcrumb's root: deselect and zoom out. */
  onClearSelection: () => void;
  onGoto:           NavigationState['handleBreadcrumbGoto'];
  descriptor:       DatasetDescriptor | null;
  level:            AdminLevel;
  /**
   * The years there are to choose among. One is stated and cannot be changed; none, and
   * the strip says nothing of a year: a dataset without years (KPI is every month there
   * is), and the profile, whose figures have years of their own.
   */
  years:            number[];
  /** The year shown; ahead of the data while a picked year is on its way. */
  displayYear:      number;
  /** The year asked for, when it is not the one shown because the level or the dataset lacks it. */
  snappedFrom:      number | null;
  onYearChange:     (year: number) => void;
}

/** Why the year shown is not the one asked for: the level lacks it, or the dataset does at every level. */
function snapSentence(descriptor: DatasetDescriptor, level: AdminLevel, asked: number, shown: number): string {
  const atAnotherLevel = descriptor.supportedLevels.some(l => yearsAt(descriptor, l).includes(asked));
  const where = atAnotherLevel ? `på nivån ${LEVEL_LABELS[level]}` : `för ${descriptor.label}`;
  return `${asked} finns inte ${where}. Visar ${shown} i stället.`;
}

/**
 * The strip under the toolbar, always there: where am I (the breadcrumb) and which
 * year am I looking at. The year control lives here so that it stays visible with the
 * sidebar collapsed.
 */
export function ContextStrip({
  selectedFeature, ancestors, onClearSelection, onGoto, descriptor, level, years, displayYear, snappedFrom, onYearChange,
}: Props) {
  const snapped = descriptor && snappedFrom !== null && years.length > 0
    ? snapSentence(descriptor, level, snappedFrom, displayYear)
    : undefined;

  return (
    <div className="h-9 flex items-center px-3 border-b border-neutral-100 bg-background flex-shrink-0 text-xs gap-2">
      <div className="flex items-center gap-1 flex-1 min-w-0 overflow-x-auto no-scrollbar">
        {selectedFeature ? (
          <button onClick={onClearSelection} className="text-brand-600 hover:text-brand-800 transition-colors whitespace-nowrap" title="Avmarkera och zooma ut">
            Sverige
          </button>
        ) : (
          <span className="text-neutral-700 font-medium whitespace-nowrap">Sverige</span>
        )}
        {selectedFeature && ancestors.map(entry => (
          <span key={`${entry.level}-${entry.code}`} className="hidden sm:flex items-center gap-1">
            <span className="text-neutral-300 mx-0.5">›</span>
            <button
              onClick={() => onGoto(entry.code, entry.label, entry.level)}
              className="text-brand-600 hover:text-brand-800 transition-colors whitespace-nowrap max-w-[9rem] truncate"
              title={entry.label}
            >
              {entry.label}
            </button>
          </span>
        ))}
        {selectedFeature && (
          <span className="flex items-center gap-1">
            <span className="text-neutral-300 mx-0.5">›</span>
            <span className="text-neutral-700 font-medium whitespace-nowrap max-w-[10rem] truncate" title={selectedFeature.label}>
              {selectedFeature.label}
            </span>
          </span>
        )}
      </div>

      {/* The year alone. What is shown and at which level is not repeated here: the view
          says it itself (a chart's title, the table's heading, the map's legend), and the
          sidebar marks both. */}
      {descriptor && years.length > 0 && (
        <div className="flex items-center gap-3 flex-shrink-0">
          {snapped && (
            <span
              className="hidden md:inline px-2 py-0.5 rounded bg-neutral-100 text-2xs text-neutral-500 whitespace-nowrap tabular-nums cursor-help"
              title={snapped}
            >
              {snappedFrom} saknas
            </span>
          )}
          {years.length > 1 ? (
            <YearControl years={years} year={displayYear} yearTitle={snapped} onChange={onYearChange} />
          ) : (
            // The only year there is: stated as the control states its year, with nothing to change.
            <span className="px-1 text-sm font-semibold text-neutral-700 tabular-nums" title={snapped}>{displayYear}</span>
          )}
        </div>
      )}
    </div>
  );
}

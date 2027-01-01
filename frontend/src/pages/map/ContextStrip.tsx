import type { AdminLevel, DatasetDescriptor, SelectedFeature } from '@/datasets/types';
import { LEVEL_LABELS } from '@/datasets/adminLevels';
import { yearsAt } from '@/datasets/years';
import YearSlider from '@/components/common/YearSlider';
import { SectionLabel } from '@/components/ui/SectionLabel';
import type { NavigationState } from '@/hooks/useNavigationState';

interface Props {
  selectedFeature:  SelectedFeature | null;
  ancestors:        NavigationState['breadcrumbAncestors'];
  /** The breadcrumb's root: deselect and zoom out. */
  onClearSelection: () => void;
  onGoto:           NavigationState['handleBreadcrumbGoto'];
  descriptor:       DatasetDescriptor | null;
  level:            AdminLevel;
  /** The year the slider shows; runs ahead of the data while it is being dragged. */
  displayYear:      number;
  onYearChange:     (year: number) => void;
}

/**
 * The strip under the toolbar, always there: where am I (the breadcrumb) and what am
 * I looking at (dataset, level, year). The year slider lives here so that it stays
 * visible with the sidebar collapsed.
 */
export function ContextStrip({
  selectedFeature, ancestors, onClearSelection, onGoto, descriptor, level, displayYear, onYearChange,
}: Props) {
  // Most datasets have one year at RegSO/DeSO; one that says which years it has there gets the slider.
  const sliderYears = descriptor ? yearsAt(descriptor, level) : [];
  const showYearSlider =
    sliderYears.length > 1 &&
    (!['RegSO', 'DeSO'].includes(level) || !!descriptor?.yearsByLevel?.[level]);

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

      <div className="flex items-center gap-3 flex-shrink-0">
        {descriptor && (
          <span className="hidden sm:flex items-baseline text-neutral-500 whitespace-nowrap">
            {/* A Kolada indicator's name can be a whole question: it must not push the year off the strip. */}
            <span className="text-neutral-700 font-medium max-w-[18rem] truncate" title={descriptor.label}>{descriptor.label}</span>
            <span>&nbsp;·&nbsp;{LEVEL_LABELS[level]}{!showYearSlider && ` · ${displayYear}`}</span>
          </span>
        )}
        {showYearSlider && descriptor && (
          <div className="flex items-center gap-2 sm:pl-3 sm:border-l sm:border-neutral-200">
            <SectionLabel className="hidden md:inline">År</SectionLabel>
            <div className="w-28 sm:w-40">
              <YearSlider
                compact
                years={sliderYears.map(String)}
                selectedYear={String(displayYear)}
                onYearChange={y => onYearChange(Number(y))}
              />
            </div>
            <span className="text-xs font-semibold text-neutral-700 tabular-nums w-8 text-right">{displayYear}</span>
          </div>
        )}
      </div>
    </div>
  );
}

import type { AdminLevel, DatasetDescriptor, SelectedFeature } from '@/datasets/types';
import { CHART_TYPE_LABELS } from '@/datasets/types';
import { COUNTY_NAMES } from '@/datasets/adminLevels';
import { Dropdown } from '@/components/ui/Dropdown';
import { SectionLabel } from '@/components/ui/SectionLabel';
import type { PageData } from '@/hooks/usePageData';
import type { ViewState } from '@/hooks/useViewState';
import { UrvalRow, type UrvalControls } from './UrvalRow';

/** A row of controls on the given background. */
const row = (background: string) => `flex items-center gap-3 px-4 py-2 border-b border-neutral-100 ${background} flex-shrink-0`;

interface Props {
  level:             AdminLevel;
  descriptor:        DatasetDescriptor | null;
  view:              ViewState;
  data:              PageData;
  activeBreakdownId: string | null;
  onBreakdownChange: (id: string) => void;
  /** The urval's criteria, while the urval is on and the view has areas to narrow. */
  urval:             UrvalControls | null;
  onSelectFeature:   (feature: SelectedFeature | null) => void;
  onLanChange:       (code: string | null) => void;
  onMuniChange:      (code: string | null) => void;
}

/**
 * The rows of controls between the context strip and the view, each there only when
 * the view on screen has use for it: the urval (which areas, in every view), the
 * chart type, which county's areas a chart shows, and the second variable of the
 * scatter plot and of the two-variable map.
 */
export function ViewControls({
  level, descriptor, view, data, activeBreakdownId, onBreakdownChange, urval,
  onSelectFeature, onLanChange, onMuniChange,
}: Props) {
  const {
    activeView, activeChartType, setActiveChartType, availableChartTypes,
    bivariateMode, bivariateDatasets, bivariateYDatasetId, setBivariateYDatasetId,
    scatterableDatasets, scatterYDatasetId, setScatterYDatasetId,
  } = view;
  const {
    needsLanFilter, needsMuniFilter, availableLans, effectiveLan, availableMunis, effectiveMuni,
    needsMultilineAreaFilter, availableMultilineLans, effectiveMultilineLan,
    availableMultilineMunis, effectiveMultilineMuni,
  } = data.areaFilter;

  const hasChartTypes = availableChartTypes.length > 1;
  const hasBreakdown  = (descriptor?.breakdownOptions?.length ?? 0) > 1
    && (activeChartType === 'donut' || activeChartType === 'multiline');

  return (
    <>
      {urval && <UrvalRow {...urval} result={data.urval} />}

      {/* Chart type sub-selector, and how the dataset's figures are split (by consumer, by fuel) */}
      {activeView === 'chart' && (hasChartTypes || hasBreakdown) && (
        <div className="flex flex-wrap items-center gap-1.5 px-4 py-2.5 border-b border-neutral-100 flex-shrink-0">
          {hasChartTypes && availableChartTypes.map(ct => (
            <button
              key={ct}
              onClick={() => setActiveChartType(ct)}
              className={[
                'px-3 py-1 rounded-full text-xs font-medium transition-colors',
                activeChartType === ct
                  ? 'bg-brand-50 text-brand-700 ring-1 ring-brand-200'
                  : 'text-neutral-500 hover:bg-neutral-100 hover:text-neutral-700',
              ].join(' ')}
            >
              {CHART_TYPE_LABELS[ct]}
            </button>
          ))}
          {hasBreakdown && descriptor?.breakdownOptions && (
            <>
              {hasChartTypes
                ? <span className="w-px h-4 bg-neutral-200 mx-1" />
                : <SectionLabel className="whitespace-nowrap mr-1.5">Fördelat på</SectionLabel>}
              <Dropdown
                value={activeBreakdownId ?? descriptor.defaultBreakdownId ?? descriptor.breakdownOptions[0].id}
                onChange={onBreakdownChange}
                options={descriptor.breakdownOptions.map(o => ({ value: o.id, label: o.label }))}
                inputSize="sm"
              />
            </>
          )}
        </div>
      )}

      {/* Area selector for multiline election time series at Region/Municipality level */}
      {activeView === 'chart' && needsMultilineAreaFilter && (
        <div className={row('bg-neutral-50')}>
          <SectionLabel className="whitespace-nowrap">Län</SectionLabel>
          <Dropdown
            inputSize="sm"
            value={effectiveMultilineLan ?? ''}
            onChange={code => {
              if (level === 'Region') {
                onSelectFeature({ code, label: COUNTY_NAMES[code] ?? code });
              } else {
                onLanChange(code);
              }
            }}
            options={availableMultilineLans.map(({ code, name }) => ({ value: code, label: name }))}
          />
          {level === 'Municipality' && (
            <>
              <SectionLabel className="whitespace-nowrap ml-2">Kommun</SectionLabel>
              <Dropdown
                inputSize="sm"
                value={effectiveMultilineMuni ?? ''}
                onChange={code => {
                  const name = data.electionResult?.labels[code] ?? code;
                  onSelectFeature({ code, label: name });
                }}
                options={availableMultilineMunis.map(({ code, name }) => ({ value: code, label: name }))}
              />
            </>
          )}
        </div>
      )}

      {/* Lan / Municipality filter */}
      {activeView === 'chart' && needsLanFilter && (
        <div className={row('bg-neutral-50')}>
          <SectionLabel className="whitespace-nowrap">Län</SectionLabel>
          <Dropdown
            inputSize="sm"
            value={effectiveLan ?? ''}
            onChange={code => onLanChange(code || null)}
            options={availableLans.map(({ code, name }) => ({ value: code, label: name }))}
          />
          {needsMuniFilter && (
            <>
              <SectionLabel className="whitespace-nowrap ml-2">Kommun</SectionLabel>
              <Dropdown
                inputSize="sm"
                value={effectiveMuni ?? ''}
                onChange={code => onMuniChange(code || null)}
                options={availableMunis.map(({ code, name }) => ({ value: code, label: name }))}
              />
            </>
          )}
        </div>
      )}

      {/* Y-axis dataset selector for bivariate map */}
      {activeView === 'map' && bivariateMode && bivariateDatasets.length > 0 && (
        <div className={row('bg-alt-50/60')}>
          <label className="text-xs font-semibold uppercase tracking-wider text-alt-500 whitespace-nowrap">Y-axel</label>
          <Dropdown
            inputSize="sm"
            value={bivariateYDatasetId ?? ''}
            onChange={val => setBivariateYDatasetId(val || null)}
            options={bivariateDatasets.map(d => ({ value: d.id, label: d.label }))}
          />
        </div>
      )}

      {/* Y-axis dataset selector for scatter chart */}
      {activeView === 'chart' && activeChartType === 'scatter' && scatterableDatasets.length > 0 && (
        <div className={row('bg-neutral-50')}>
          <SectionLabel className="whitespace-nowrap">Y-axel</SectionLabel>
          <Dropdown
            inputSize="sm"
            value={scatterYDatasetId ?? ''}
            onChange={val => setScatterYDatasetId(val || null)}
            options={scatterableDatasets.map(d => ({ value: d.id, label: d.label }))}
          />
        </div>
      )}
    </>
  );
}

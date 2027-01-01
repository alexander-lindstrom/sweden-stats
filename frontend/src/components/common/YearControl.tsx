import * as SliderPrimitive from '@radix-ui/react-slider';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface Props {
  /** The years to choose among, ascending; at least two. */
  years:    number[];
  /** The chosen year: one of `years`. */
  year:     number;
  /** Something to say about the year on hover: that it is not the one asked for, and why. */
  yearTitle?: string;
  onChange: (year: number) => void;
}

/** Every fifth year gets a taller tick once there are more ticks than can be counted at a glance. */
const MANY_YEARS = 10;

/**
 * The year, and the two ways to change it: a step to the year before or after, and a
 * track to drag along or click on.
 *
 * Both go by the years there are, not by the calendar: a step from an election goes to
 * the next election, and the track has one stop per year on offer, evenly spaced. The
 * track says how many years there are (a tick each) and which (the first and last at
 * its ends). Below `lg` the stepper is the whole control: on a phone a track is too
 * short to hit a year on, and between `md` and `lg`, with the sidebar open, it leaves
 * the breadcrumb no room.
 */
export default function YearControl({ years, year, yearTitle, onChange }: Props) {
  const last     = years.length - 1;
  const at       = Math.max(0, years.indexOf(year));
  const previous = years[at - 1];
  const next     = years[at + 1];

  // Years with gaps between them (elections) have no fifth years to mark.
  const everyYear = years[last] - years[0] === last;
  const isMarked  = (y: number) => everyYear && years.length > MANY_YEARS && y % 5 === 0;

  return (
    <div className="flex items-center gap-2">
      <div className="hidden lg:flex items-center gap-1.5">
        <span className="text-2xs text-neutral-400 tabular-nums">{years[0]}</span>
        <SliderPrimitive.Root
          min={0}
          max={last}
          step={1}
          value={[at]}
          onValueChange={([i]) => { if (years[i] !== undefined) { onChange(years[i]); } }}
          className="relative flex items-center select-none touch-none w-40 xl:w-48 h-6 cursor-pointer"
        >
          <SliderPrimitive.Track className="relative grow h-0.5">
            {/* Radix keeps the thumb inside the track, so its centre rests half a thumb
                (8 px) in from either end: the line and its ticks cover that stretch, from
                the first year to the last. */}
            <span className="absolute inset-x-2 inset-y-0 rounded-full bg-neutral-200 pointer-events-none" aria-hidden>
              {years.map((y, i) => (
                <span
                  key={y}
                  className={`absolute top-1/2 w-px -translate-x-1/2 -translate-y-1/2 bg-neutral-300 ${isMarked(y) ? 'h-2.5' : 'h-1.5'}`}
                  style={{ left: `${(i / last) * 100}%` }}
                />
              ))}
            </span>
          </SliderPrimitive.Track>
          <SliderPrimitive.Thumb
            aria-label="År"
            aria-valuetext={String(year)}
            className="block w-4 h-4 rounded-full bg-background border-2 border-brand-500 shadow-sm
                       hover:border-brand-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/30
                       transition-colors"
          />
        </SliderPrimitive.Root>
        <span className="text-2xs text-neutral-400 tabular-nums">{years[last]}</span>
      </div>

      <div className="flex items-center">
        <Button
          variant="ghost"
          size="icon-sm"
          disabled={previous === undefined}
          onClick={() => { if (previous !== undefined) { onChange(previous); } }}
          aria-label={previous !== undefined ? `Föregående år: ${previous}` : 'Föregående år'}
          title={previous !== undefined ? `Föregående år: ${previous}` : undefined}
        >
          <ChevronLeft className="w-4 h-4" />
        </Button>
        <span className="w-9 text-center text-sm font-semibold text-neutral-700 tabular-nums" title={yearTitle}>{year}</span>
        <Button
          variant="ghost"
          size="icon-sm"
          disabled={next === undefined}
          onClick={() => { if (next !== undefined) { onChange(next); } }}
          aria-label={next !== undefined ? `Nästa år: ${next}` : 'Nästa år'}
          title={next !== undefined ? `Nästa år: ${next}` : undefined}
        >
          <ChevronRight className="w-4 h-4" />
        </Button>
      </div>
    </div>
  );
}

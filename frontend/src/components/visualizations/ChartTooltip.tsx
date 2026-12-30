import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { UI } from '@/theme';
import { OFFSET, placeTooltip } from './tooltipPlacement';

interface Props {
  /** The pointer, in window coordinates (`event.clientX`, `event.clientY`). */
  x: number;
  y: number;
  children: ReactNode;
}

/**
 * The tooltip of every chart: one look (`UI.tooltip`), beside the pointer, never
 * cut by the window. It is rendered in the body, so no panel or stage can lie over it.
 */
export function ChartTooltip({ x, y, children }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  // Every render: the content, and so the size, can change without the pointer moving.
  useLayoutEffect(() => {
    if (ref.current) { placeTooltip(ref.current, x, y); }
  });
  return createPortal(
    <div ref={ref} className={`${UI.tooltip} w-max max-w-xs`} style={{ left: x + OFFSET, top: y - 10 }}>
      {children}
    </div>,
    document.body,
  );
}

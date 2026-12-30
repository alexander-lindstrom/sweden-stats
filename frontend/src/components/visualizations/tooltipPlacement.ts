export const OFFSET = 14;   // from the pointer to the tooltip's near edge
const EDGE   = 8;    // kept clear of the window's edge

/**
 * Puts a `position: fixed` tooltip beside the pointer and keeps all of it in the
 * window: it goes to the pointer's left when the right has no room, and is held
 * off the top and bottom edges. For a tooltip a chart moves itself, by its element.
 */
export function placeTooltip(el: HTMLElement, clientX: number, clientY: number): void {
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  const right = clientX + OFFSET;
  const left  = right + w > window.innerWidth - EDGE ? clientX - OFFSET - w : right;
  const top   = Math.min(clientY - 10, window.innerHeight - EDGE - h);
  el.style.left = `${Math.max(EDGE, left)}px`;
  el.style.top  = `${Math.max(EDGE, top)}px`;
}

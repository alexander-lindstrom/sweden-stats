import { hcl, rgb } from 'd3';

/** WCAG relative luminance, 0 (black) to 1 (white). */
function luminance(color: string): number {
  const { r, g, b } = rgb(color);
  const linear = (v: number) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** WCAG contrast ratio between two colours, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * `color`, lightened along its own hue until it stands `min`:1 against a dark
 * `background`; unchanged if it already does. For colours the theme does not own
 * (a party's) that would otherwise vanish into a dark page.
 */
export function liftTo(color: string, background: string, min: number): string {
  if (contrast(color, background) >= min) { return color; }
  const { h, c, l } = hcl(color);
  for (let lightness = l; lightness <= 100; lightness += 1) {
    const lifted = hcl(h, c, lightness).formatHex();
    if (contrast(lifted, background) >= min) { return lifted; }
  }
  return color;
}

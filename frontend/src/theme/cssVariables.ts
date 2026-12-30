import { STEPS, type Scale, type Theme } from './types';

/** "#1e40af" as "30 64 175", the form Tailwind needs to add opacity (`bg-brand-500/10`). */
function channels(hex: string): string {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? [...h].map(c => c + c).join('') : h;
  return [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16)).join(' ');
}

function scale(name: string, s: Scale): Record<string, string> {
  return Object.fromEntries(STEPS.map(step => [`--${name}-${step}`, channels(s[step])]));
}

/**
 * The CSS variables a theme puts on the page. tailwind.config.ts writes them into
 * the stylesheet and maps its colour names to them, so this file is the one place
 * that says which variable a part of the theme becomes.
 */
export function cssVariables(t: Theme): Record<string, string> {
  const level = Object.entries(t.level).flatMap(([name, c]) => [
    [`--level-${name.toLowerCase()}`, channels(c.background)],
    [`--level-${name.toLowerCase()}-foreground`, channels(c.foreground)],
  ]);
  return {
    'color-scheme': t.scheme,
    ...scale('neutral', t.neutral),
    ...scale('brand', t.brand),
    ...scale('compare', t.compare),
    ...scale('danger', t.danger),
    ...scale('alt', t.alt),
    '--positive': channels(t.positive),
    '--negative': channels(t.negative),
    '--tooltip': channels(t.tooltip.background),
    '--tooltip-foreground': channels(t.tooltip.foreground),
    '--tooltip-muted': channels(t.tooltip.muted),
    '--tooltip-faint': channels(t.tooltip.faint),
    ...Object.fromEntries(level),

    // The names the shadcn components (Button, Dropdown) are written against.
    '--background': channels(t.background),
    '--foreground': channels(t.neutral[900]),
    '--muted': channels(t.neutral[100]),
    '--muted-foreground': channels(t.neutral[500]),
    '--popover': channels(t.background),
    '--popover-foreground': channels(t.neutral[900]),
    '--card': channels(t.neutral[50]),
    '--card-foreground': channels(t.neutral[900]),
    '--border': channels(t.neutral[200]),
    '--input': channels(t.neutral[200]),
    '--primary': channels(t.brand[600]),
    '--primary-foreground': channels(t.background),
    '--secondary': channels(t.neutral[100]),
    '--secondary-foreground': channels(t.neutral[900]),
    '--accent': channels(t.brand[100]),
    '--accent-foreground': channels(t.brand[800]),
    '--destructive': channels(t.danger[500]),
    '--destructive-foreground': channels(t.background),
    '--ring': channels(t.brand[600]),

    '--radius': t.radius,
    '--font-sans': t.fontFamily,
  };
}

import { dismissToast, useToasts } from './toast';
import { Button } from '@/components/ui/button';

/**
 * Bottom-centre snackbar stack. Mount once, near the top of the page; hooks
 * push messages with showToast().
 */
export function Toaster() {
  const toasts = useToasts();
  if (toasts.length === 0) { return null; }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 inset-x-0 z-50 flex flex-col items-center gap-2 px-4 pointer-events-none"
    >
      {toasts.map(t => (
        <div
          key={t.id}
          className="pointer-events-auto flex items-center gap-2 w-full sm:w-auto sm:max-w-md bg-tooltip text-tooltip-foreground text-sm rounded-lg shadow-lg pl-4 pr-1.5 py-2"
        >
          <span className="flex-1 leading-snug">{t.message}</span>
          {t.action && (
            <Button variant="ghost" size="xs"
              onClick={() => { t.action!.onClick(); dismissToast(t.id); }}
              className="flex-shrink-0 px-2 font-semibold text-tooltip-foreground underline underline-offset-2 hover:text-tooltip-foreground hover:bg-white/10"
            >
              {t.action.label}
            </Button>
          )}
          <Button variant="ghost" size="icon-sm"
            onClick={() => dismissToast(t.id)}
            aria-label="Stäng"
            className="flex-shrink-0 text-lg leading-none text-tooltip-muted hover:text-tooltip-foreground hover:bg-white/10"
          >
            ×
          </Button>
        </div>
      ))}
    </div>
  );
}

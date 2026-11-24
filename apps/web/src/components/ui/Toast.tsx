import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import { Toast as T } from 'radix-ui';
import { cx } from '../../lib/cx';
import { useToasts } from '../../lib/toast';

const ICONS = {
  neutral: <Info size={16} strokeWidth={1.5} className="text-fg-secondary" />,
  success: <CircleCheck size={16} strokeWidth={1.5} className="text-success" />,
  danger: <CircleAlert size={16} strokeWidth={1.5} className="text-danger" />,
};

export function Toaster() {
  const { items, dismiss } = useToasts();
  return (
    <T.Provider swipeDirection="right" duration={5000}>
      {items.map((t) => (
        <T.Root
          key={t.id}
          onOpenChange={(open) => {
            if (!open) dismiss(t.id);
          }}
          className={cx(
            'anim-toast flex w-full items-start gap-3 rounded-md border border-separator bg-surface p-3 shadow-2',
          )}
        >
          <span className="mt-px">{ICONS[t.tone]}</span>
          <div className="flex flex-1 flex-col gap-0.5">
            <T.Title className="text-sm font-medium text-fg">{t.title}</T.Title>
            {t.description && (
              <T.Description className="text-xs text-fg-secondary">{t.description}</T.Description>
            )}
          </div>
          <T.Close
            aria-label="Dismiss"
            className="rounded-xs p-0.5 text-fg-tertiary hover:bg-fill hover:text-fg"
          >
            <X size={14} strokeWidth={1.5} />
          </T.Close>
        </T.Root>
      ))}
      <T.Viewport className="fixed bottom-4 right-4 z-[60] flex w-[min(360px,calc(100vw-32px))] flex-col gap-2 outline-none" />
    </T.Provider>
  );
}

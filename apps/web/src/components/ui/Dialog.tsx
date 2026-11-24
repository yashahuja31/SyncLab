import { X } from 'lucide-react';
import { AlertDialog, Dialog as D } from 'radix-ui';
import { useState, type ReactNode } from 'react';
import { cx } from '../../lib/cx';
import { Button } from './Button';
import { IconButton } from './IconButton';

const overlay = 'anim-fade fixed inset-0 z-40 bg-scrim';
const panel = cx(
  'anim-dialog fixed left-1/2 top-[12vh] z-50 w-[calc(100vw-32px)] -translate-x-1/2',
  'rounded-lg border border-separator bg-surface shadow-3 outline-none',
);

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  width = 440,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  width?: number;
}) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className={overlay} />
        <D.Content className={panel} style={{ maxWidth: width }}>
          <div className="flex items-start justify-between gap-4 px-6 pb-2 pt-5">
            <div className="flex flex-col gap-1">
              <D.Title className="text-lg font-semibold text-fg">{title}</D.Title>
              {description ? (
                <D.Description className="text-sm text-fg-secondary">{description}</D.Description>
              ) : (
                <D.Description className="sr-only">{title}</D.Description>
              )}
            </div>
            <D.Close asChild>
              <IconButton label="Close" size="sm" tooltip={false} className="-mr-2 -mt-1">
                <X size={16} strokeWidth={1.5} />
              </IconButton>
            </D.Close>
          </div>
          {children && <div className="px-6 py-3">{children}</div>}
          {footer && <div className="flex justify-end gap-2 px-6 pb-5 pt-3">{footer}</div>}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

/** Confirmation for destructive actions. Focus starts on Cancel. */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  onConfirm,
  tone = 'danger',
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  onConfirm: () => Promise<void> | void;
  tone?: 'danger' | 'primary';
  children?: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className={overlay} />
        <AlertDialog.Content className={panel} style={{ maxWidth: 400 }}>
          <div className="flex flex-col gap-2 px-6 pt-5">
            <AlertDialog.Title className="text-lg font-semibold text-fg">{title}</AlertDialog.Title>
            <AlertDialog.Description className="text-sm text-fg-secondary">
              {description}
            </AlertDialog.Description>
          </div>
          {children && <div className="px-6 pt-3">{children}</div>}
          <div className="flex justify-end gap-2 px-6 pb-5 pt-5">
            <AlertDialog.Cancel asChild>
              <Button>Cancel</Button>
            </AlertDialog.Cancel>
            <Button
              variant={tone}
              loading={busy}
              onClick={() => {
                setBusy(true);
                void Promise.resolve(onConfirm()).finally(() => {
                  setBusy(false);
                });
              }}
            >
              {confirmLabel}
            </Button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

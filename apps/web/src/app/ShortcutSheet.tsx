import { Dialog } from '../components/ui/Dialog';
import { Kbd } from '../components/ui/Kbd';
import { SHORTCUT_GROUPS } from '../lib/shortcuts';

export function ShortcutList() {
  return (
    <div className="flex flex-col gap-5">
      {SHORTCUT_GROUPS.map((g) => (
        <section key={g.title} className="flex flex-col gap-1">
          <h3 className="pb-1 text-xs font-medium text-fg-secondary">{g.title}</h3>
          <ul className="flex flex-col">
            {g.items.map((s) => (
              <li
                key={s.label}
                className="flex items-center justify-between border-b border-separator py-2 text-sm text-fg last:border-b-0"
              >
                <span>{s.label}</span>
                <span className="flex gap-1">
                  {s.keys.map((k) => (
                    <Kbd key={k}>{k}</Kbd>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function ShortcutSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Keyboard shortcuts" width={480}>
      <div className="pb-3">
        <ShortcutList />
      </div>
    </Dialog>
  );
}

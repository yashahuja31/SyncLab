import {
  DoorOpen,
  Keyboard,
  LayoutGrid,
  LogOut,
  Monitor,
  Moon,
  Plus,
  Search,
  Settings,
  Sun,
} from 'lucide-react';
import { Dialog as D } from 'radix-ui';
import { useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../api/auth-store';
import { useRooms } from '../api/queries';
import { logout } from '../api/session';
import { Kbd } from '../components/ui/Kbd';
import { cx } from '../lib/cx';
import { SHORTCUTS } from '../lib/shortcuts';
import { relativeTime } from '../lib/time';
import { useAppearance } from '../theme/appearance';
import { useUi } from './ui-store';

type Command = {
  id: string;
  group: 'This room' | 'Actions' | 'Rooms';
  label: string;
  hint?: string;
  icon: ReactNode;
  run: () => void;
};

const I = { size: 16, strokeWidth: 1.5 } as const;

export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const navigate = useNavigate();
  const { data: rooms } = useRooms();
  const openDialog = useUi((s) => s.open);
  const contextActions = useUi((s) => s.contextActions);
  const setTheme = useAppearance((s) => s.setTheme);
  const authed = useAuth((s) => s.status === 'authenticated');

  const commands = useMemo<Command[]>(() => {
    const go = (path: string) => () => void navigate(path);
    const actions: Command[] = [
      {
        id: 'new',
        group: 'Actions',
        label: 'New room',
        icon: <Plus {...I} />,
        run: () => {
          openDialog('create-room');
        },
      },
      {
        id: 'join',
        group: 'Actions',
        label: 'Join a room',
        icon: <DoorOpen {...I} />,
        run: () => {
          openDialog('join-room');
        },
      },
      {
        id: 'rooms',
        group: 'Actions',
        label: 'Go to rooms',
        icon: <LayoutGrid {...I} />,
        run: go('/rooms'),
      },
      {
        id: 'settings',
        group: 'Actions',
        label: 'Open settings',
        icon: <Settings {...I} />,
        run: go('/settings'),
      },
      {
        id: 'light',
        group: 'Actions',
        label: 'Use light theme',
        icon: <Sun {...I} />,
        run: () => {
          setTheme('light');
        },
      },
      {
        id: 'dark',
        group: 'Actions',
        label: 'Use dark theme',
        icon: <Moon {...I} />,
        run: () => {
          setTheme('dark');
        },
      },
      {
        id: 'system',
        group: 'Actions',
        label: 'Match system theme',
        icon: <Monitor {...I} />,
        run: () => {
          setTheme('system');
        },
      },
      {
        id: 'shortcuts',
        group: 'Actions',
        label: 'Keyboard shortcuts',
        icon: <Keyboard {...I} />,
        run: () => {
          openDialog('shortcuts');
        },
      },
      {
        id: 'logout',
        group: 'Actions',
        label: 'Sign out',
        icon: <LogOut {...I} />,
        run: () => {
          void logout().then(() => navigate('/login'));
        },
      },
    ];
    const roomCommands: Command[] = (rooms ?? []).map((r) => ({
      id: `room-${r.id}`,
      group: 'Rooms',
      label: r.name,
      hint: `Active ${relativeTime(r.lastActivityAt)}`,
      icon: (
        <span className="flex size-4 items-center justify-center rounded-[4px] bg-fill-strong text-2xs font-semibold text-fg-secondary group-aria-selected:bg-white/20 group-aria-selected:text-on-fill">
          {r.name.slice(0, 1).toUpperCase()}
        </span>
      ),
      run: go(`/rooms/${r.id}`),
    }));
    const here: Command[] = contextActions.map((a) => ({
      ...a,
      id: `ctx-${a.id}`,
      group: 'This room',
    }));
    return authed ? [...here, ...roomCommands, ...actions] : actions;
  }, [rooms, navigate, openDialog, setTheme, authed, contextActions]);

  const q = query.trim().toLowerCase();
  const results = q ? commands.filter((c) => c.label.toLowerCase().includes(q)) : commands;
  const current = Math.min(active, Math.max(results.length - 1, 0));

  const runAt = (index: number) => {
    const cmd = results[index];
    if (!cmd) return;
    onOpenChange(false);
    setQuery('');
    setActive(0);
    cmd.run();
  };

  let lastGroup: Command['group'] | null = null;

  return (
    <D.Root
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o) {
          setQuery('');
          setActive(0);
        }
      }}
    >
      <D.Portal>
        <D.Overlay className="anim-fade fixed inset-0 z-40 bg-scrim" />
        <D.Content
          className="anim-dialog fixed left-1/2 top-[14vh] z-50 w-[calc(100vw-32px)] max-w-[560px] -translate-x-1/2 overflow-hidden rounded-lg border border-separator bg-surface shadow-3 outline-none"
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((current + 1) % Math.max(results.length, 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((current - 1 + results.length) % Math.max(results.length, 1));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              runAt(current);
            }
          }}
        >
          <D.Title className="sr-only">Command palette</D.Title>
          <D.Description className="sr-only">
            Search rooms and actions. Use arrow keys to choose and Enter to run.
          </D.Description>
          <div className="flex items-center gap-2 border-b border-separator px-4">
            <Search size={16} strokeWidth={1.5} className="text-fg-tertiary" aria-hidden="true" />
            <input
              autoFocus
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              placeholder="Search rooms and actions"
              role="combobox"
              aria-expanded="true"
              aria-controls="palette-results"
              aria-activedescendant={
                results[current] ? `palette-${results[current].id}` : undefined
              }
              aria-autocomplete="list"
              className="h-12 flex-1 bg-transparent text-base text-fg outline-none placeholder:text-fg-tertiary"
            />
            <Kbd>Esc</Kbd>
          </div>
          <ul
            id="palette-results"
            role="listbox"
            aria-label="Results"
            className="max-h-[50vh] overflow-y-auto p-2"
          >
            {results.length === 0 && (
              <li className="px-3 py-8 text-center text-sm text-fg-secondary">
                No rooms or actions match “{query}”.
              </li>
            )}
            {results.map((cmd, i) => {
              const header = cmd.group !== lastGroup ? cmd.group : null;
              lastGroup = cmd.group;
              return (
                <li key={cmd.id} role="presentation">
                  {header && (
                    <div className="px-3 pb-1 pt-2 text-2xs font-medium text-fg-secondary">
                      {header}
                    </div>
                  )}
                  <div
                    id={`palette-${cmd.id}`}
                    role="option"
                    aria-selected={i === current}
                    onMouseMove={() => {
                      setActive(i);
                    }}
                    onClick={() => {
                      runAt(i);
                    }}
                    className={cx(
                      'group flex h-9 cursor-default items-center gap-3 rounded-xs px-3 text-sm',
                      i === current ? 'bg-accent text-on-fill' : 'text-fg',
                    )}
                  >
                    <span
                      className={cx(
                        'flex w-4 justify-center',
                        i === current ? 'text-on-fill' : 'text-fg-secondary',
                      )}
                    >
                      {cmd.icon}
                    </span>
                    <span className="flex-1 truncate">{cmd.label}</span>
                    {cmd.hint && (
                      <span
                        className={cx(
                          'text-xs',
                          i === current ? 'text-on-fill/80' : 'text-fg-secondary',
                        )}
                      >
                        {cmd.hint}
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="flex items-center justify-between border-t border-separator px-4 py-2 text-xs text-fg-secondary">
            <span className="flex items-center gap-1.5">
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd> to move, <Kbd>Enter</Kbd> to open
            </span>
            <span className="flex items-center gap-1">
              {SHORTCUTS.palette.keys.map((k) => (
                <Kbd key={k}>{k}</Kbd>
              ))}
            </span>
          </div>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

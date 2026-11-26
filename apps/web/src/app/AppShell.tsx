import { Keyboard, LayoutGrid, LogOut, Search, Settings } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router';
import { useAuth } from '../api/auth-store';
import { useRooms } from '../api/queries';
import { logout } from '../api/session';
import { Logo } from '../components/brand/Logo';
import { ThemeToggleButton } from '../components/theme/ThemeToggleButton';
import { Avatar } from '../components/ui/Avatar';
import { IconButton } from '../components/ui/IconButton';
import { Kbd } from '../components/ui/Kbd';
import { Menu, MenuItem, MenuLabel, MenuSeparator } from '../components/ui/Menu';
import { cx } from '../lib/cx';
import { SHORTCUTS } from '../lib/shortcuts';
import { OfflineBanner } from './OfflineBanner';
import { useUi } from './ui-store';

const I = { size: 16, strokeWidth: 1.5 } as const;

function NavItem({ to, icon, children }: { to: string; icon: ReactNode; children: ReactNode }) {
  return (
    <NavLink
      to={to}
      end
      className={({ isActive }) =>
        cx(
          'flex h-8 items-center gap-2.5 rounded-sm px-2.5 text-sm transition-colors duration-(--dur-fast)',
          isActive
            ? 'bg-fill-strong font-medium text-fg'
            : 'text-fg-secondary hover:bg-fill hover:text-fg',
        )
      }
    >
      {icon}
      {children}
    </NavLink>
  );
}

function UserMenu({ compact = false }: { compact?: boolean }) {
  const user = useAuth((s) => s.user);
  const navigate = useNavigate();
  const openDialog = useUi((s) => s.open);
  if (!user) return null;
  return (
    <Menu
      align={compact ? 'end' : 'start'}
      trigger={
        <button
          type="button"
          // With the name shown, the visible text is the button's name (WCAG 2.5.3); the menu
          // trigger already announces that it opens a menu. The avatar alone needs a label.
          aria-label={compact ? `Account menu for ${user.displayName}` : undefined}
          className={cx(
            'flex items-center gap-2.5 rounded-sm text-left hover:bg-fill',
            compact ? 'p-1' : 'w-full px-2 py-1.5',
          )}
        >
          <Avatar user={user} size={compact ? 26 : 28} />
          {!compact && (
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-sm font-medium text-fg">{user.displayName}</span>
              <span className="truncate text-xs text-fg-secondary">@{user.username}</span>
            </span>
          )}
        </button>
      }
    >
      <MenuLabel>{user.email}</MenuLabel>
      <MenuItem
        icon={<Settings size={14} strokeWidth={1.5} />}
        shortcut={SHORTCUTS.settings.keys}
        onSelect={() => void navigate('/settings')}
      >
        Settings
      </MenuItem>
      <MenuItem
        icon={<Keyboard size={14} strokeWidth={1.5} />}
        shortcut={SHORTCUTS.shortcuts.keys}
        onSelect={() => {
          openDialog('shortcuts');
        }}
      >
        Keyboard shortcuts
      </MenuItem>
      <MenuSeparator />
      <MenuItem
        icon={<LogOut size={14} strokeWidth={1.5} />}
        onSelect={() => {
          void logout().then(() => navigate('/login'));
        }}
      >
        Sign out
      </MenuItem>
    </Menu>
  );
}

function RecentRooms() {
  const { data } = useRooms();
  const recent = (data ?? []).slice(0, 5);
  if (recent.length === 0) return null;
  return (
    <div className="flex flex-col gap-0.5">
      <h2 className="px-2.5 pb-1 pt-4 text-2xs font-medium text-fg-secondary">Recent</h2>
      {recent.map((r) => (
        <Link
          key={r.id}
          to={`/rooms/${r.id}`}
          className="flex h-8 items-center gap-2.5 rounded-sm px-2.5 text-sm text-fg-secondary hover:bg-fill hover:text-fg"
        >
          <span
            aria-hidden="true"
            className="flex size-4 shrink-0 items-center justify-center rounded-[4px] bg-fill-strong text-2xs font-semibold"
          >
            {r.name.slice(0, 1).toUpperCase()}
          </span>
          <span className="truncate">{r.name}</span>
        </Link>
      ))}
    </div>
  );
}

function SearchButton() {
  const open = useUi((s) => s.open);
  return (
    <button
      type="button"
      onClick={() => {
        open('palette');
      }}
      className="flex h-8 w-full items-center gap-2 rounded-sm border border-separator bg-surface px-2.5 text-sm text-fg-secondary hover:border-border-strong"
    >
      <Search size={14} strokeWidth={1.5} />
      <span className="flex-1 text-left">Search</span>
      <span className="flex gap-0.5">
        {SHORTCUTS.palette.keys.map((k) => (
          <Kbd key={k}>{k}</Kbd>
        ))}
      </span>
    </button>
  );
}

/** Signed-in layout: sidebar on desktop, compact top bar on phones. */
export function AppShell() {
  const openDialog = useUi((s) => s.open);
  const navigate = useNavigate();
  return (
    <div className="flex min-h-dvh flex-col bg-canvas md:flex-row">
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r border-separator bg-surface-2 md:flex dark:bg-surface">
        <div className="flex h-14 items-center px-4">
          <Link to="/rooms" aria-label="SyncLab rooms">
            <Logo />
          </Link>
        </div>
        <div className="px-3 pb-2">
          <SearchButton />
        </div>
        <nav aria-label="Main" className="flex flex-1 flex-col gap-0.5 overflow-y-auto px-3">
          <NavItem to="/rooms" icon={<LayoutGrid {...I} />}>
            Rooms
          </NavItem>
          <NavItem to="/settings" icon={<Settings {...I} />}>
            Settings
          </NavItem>
          <RecentRooms />
        </nav>
        <div className="flex items-center gap-1 border-t border-separator p-3">
          <div className="min-w-0 flex-1">
            <UserMenu />
          </div>
          <ThemeToggleButton />
        </div>
      </aside>

      <header className="glass sticky top-0 z-20 flex h-12 items-center justify-between border-x-0 border-t-0 px-4 md:hidden">
        <Link to="/rooms" aria-label="SyncLab rooms">
          <Logo size={20} />
        </Link>
        <div className="flex items-center gap-1">
          <IconButton
            label="Search"
            onClick={() => {
              openDialog('palette');
            }}
          >
            <Search {...I} />
          </IconButton>
          <IconButton
            label="Settings"
            onClick={() => {
              void navigate('/settings');
            }}
          >
            <Settings {...I} />
          </IconButton>
          <UserMenu compact />
        </div>
      </header>

      <div className="flex min-w-0 flex-1 flex-col">
        <OfflineBanner />
        <Outlet />
      </div>
    </div>
  );
}

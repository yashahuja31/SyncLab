import { Outlet, useNavigate } from 'react-router';
import { useHotkeys } from '../lib/hotkeys';
import { CommandPalette } from './CommandPalette';
import { CreateRoomDialog, JoinRoomDialog } from './RoomDialogs';
import { ShortcutSheet } from './ShortcutSheet';
import { useUi, type GlobalDialog } from './ui-store';

/**
 * Wraps every signed-in route with the global overlays (command palette, shortcut sheet, create and
 * join dialogs) and their keyboard shortcuts.
 */
export function AuthedRoot() {
  const { dialog, open, close } = useUi();
  const navigate = useNavigate();
  useHotkeys([
    {
      key: 'k',
      mod: true,
      whileTyping: true,
      handler: () => {
        if (dialog === 'palette') close();
        else open('palette');
      },
    },
    {
      key: '?',
      handler: () => {
        open('shortcuts');
      },
    },
    {
      key: ',',
      mod: true,
      whileTyping: true,
      handler: () => {
        void navigate('/settings');
      },
    },
  ]);
  const bind = (name: Exclude<GlobalDialog, null>) => ({
    open: dialog === name,
    onOpenChange: (o: boolean) => {
      if (o) open(name);
      else close();
    },
  });
  return (
    <>
      <Outlet />
      <CommandPalette {...bind('palette')} />
      <ShortcutSheet {...bind('shortcuts')} />
      <CreateRoomDialog {...bind('create-room')} />
      <JoinRoomDialog {...bind('join-room')} />
    </>
  );
}

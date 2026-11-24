import { MOD } from './hotkeys';

export type ShortcutDef = { keys: string[]; label: string };
export type ShortcutGroup = { title: string; items: ShortcutDef[] };

export const SHORTCUTS = {
  palette: { keys: [MOD, 'K'], label: 'Open the command palette' },
  shortcuts: { keys: ['?'], label: 'Show keyboard shortcuts' },
  settings: { keys: [MOD, ','], label: 'Open settings' },
} satisfies Record<string, ShortcutDef>;

/**
 * Shortcuts shown in the shortcut sheet and in Settings. Only shortcuts that work are listed; the
 * editor and whiteboard add theirs when those features ship.
 */
export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  { title: 'General', items: [SHORTCUTS.palette, SHORTCUTS.shortcuts, SHORTCUTS.settings] },
  {
    title: 'In lists and dialogs',
    items: [
      { keys: ['↑', '↓'], label: 'Move between results' },
      { keys: ['Enter'], label: 'Open the selected result' },
      { keys: ['Esc'], label: 'Close the dialog' },
    ],
  },
];

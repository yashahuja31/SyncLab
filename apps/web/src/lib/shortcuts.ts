import { MOD } from './hotkeys';

export type ShortcutDef = { keys: string[]; label: string };
export type ShortcutGroup = { title: string; items: ShortcutDef[] };

export const SHORTCUTS = {
  palette: { keys: [MOD, 'K'], label: 'Open the command palette' },
  shortcuts: { keys: ['?'], label: 'Show keyboard shortcuts' },
  settings: { keys: [MOD, ','], label: 'Open settings' },
} satisfies Record<string, ShortcutDef>;

/**
 * Shortcuts shown in the shortcut sheet and in Settings. Only shortcuts that work are listed.
 * Whiteboard keys act while the board has focus (click it first); editor keys are Monaco's own.
 */
export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  { title: 'General', items: [SHORTCUTS.palette, SHORTCUTS.shortcuts, SHORTCUTS.settings] },
  {
    title: 'Code editor',
    items: [
      { keys: [MOD, 'Enter'], label: 'Run the code (editors and owners)' },
      { keys: [MOD, 'F'], label: 'Find in the file' },
      { keys: [MOD, '/'], label: 'Comment or uncomment the line' },
      { keys: ['Alt', '↑'], label: 'Move the line up (↓ for down)' },
      { keys: ['F1'], label: 'All editor commands' },
    ],
  },
  {
    title: 'Whiteboard tools',
    items: [
      { keys: ['V'], label: 'Select and move' },
      { keys: ['H'], label: 'Pan (or hold Space)' },
      { keys: ['R'], label: 'Rectangle (Shift for a square)' },
      { keys: ['O'], label: 'Ellipse (Shift for a circle)' },
      { keys: ['L'], label: 'Line' },
      { keys: ['A'], label: 'Arrow' },
      { keys: ['T'], label: 'Text (double-click text to edit)' },
      { keys: ['P'], label: 'Pen' },
    ],
  },
  {
    title: 'Whiteboard editing',
    items: [
      { keys: [MOD, 'Z'], label: 'Undo your last change' },
      { keys: [MOD, 'Shift', 'Z'], label: 'Redo' },
      { keys: [MOD, 'D'], label: 'Duplicate the selection' },
      { keys: [MOD, 'A'], label: 'Select everything' },
      { keys: ['Del'], label: 'Delete the selection' },
      { keys: [']', '['], label: 'Bring to front / send to back' },
      { keys: ['↑', '↓', '←', '→'], label: 'Nudge (Shift for 10 px)' },
      { keys: [MOD, 'Scroll'], label: 'Zoom at the pointer' },
      { keys: ['Esc'], label: 'Clear the selection' },
    ],
  },
  {
    title: 'In lists and dialogs',
    items: [
      { keys: ['↑', '↓'], label: 'Move between results' },
      { keys: ['Enter'], label: 'Open the selected result' },
      { keys: ['Esc'], label: 'Close the dialog' },
    ],
  },
];

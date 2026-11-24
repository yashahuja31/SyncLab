import type { ReactNode } from 'react';
import { create } from 'zustand';

export type GlobalDialog = 'create-room' | 'join-room' | 'shortcuts' | 'palette' | null;

/** A command contributed by the current page (e.g. the open room) to the command palette. */
export type ContextAction = { id: string; label: string; icon: ReactNode; run: () => void };

/** Global overlays that can be opened from anywhere (sidebar, palette, shortcuts). */
export const useUi = create<{
  dialog: GlobalDialog;
  open: (d: Exclude<GlobalDialog, null>) => void;
  close: () => void;
  /** Actions for the page in view, listed first in the command palette ("This room"). */
  contextActions: ContextAction[];
  setContextActions: (actions: ContextAction[]) => void;
}>((set) => ({
  dialog: null,
  open: (dialog) => {
    set({ dialog });
  },
  close: () => {
    set({ dialog: null });
  },
  contextActions: [],
  setContextActions: (contextActions) => {
    set({ contextActions });
  },
}));

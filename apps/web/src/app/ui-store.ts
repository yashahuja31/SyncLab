import { create } from 'zustand';

export type GlobalDialog = 'create-room' | 'join-room' | 'shortcuts' | 'palette' | null;

/** Global overlays that can be opened from anywhere (sidebar, palette, shortcuts). */
export const useUi = create<{
  dialog: GlobalDialog;
  open: (d: Exclude<GlobalDialog, null>) => void;
  close: () => void;
}>((set) => ({
  dialog: null,
  open: (dialog) => {
    set({ dialog });
  },
  close: () => {
    set({ dialog: null });
  },
}));

import { create } from 'zustand';

export type ToastTone = 'neutral' | 'success' | 'danger';
export type ToastItem = { id: number; title: string; description?: string; tone: ToastTone };

type ToastState = {
  items: ToastItem[];
  push: (t: Omit<ToastItem, 'id'>) => void;
  dismiss: (id: number) => void;
};

let nextId = 1;

/** At most three toasts are kept; older ones drop off. */
export const useToasts = create<ToastState>((set) => ({
  items: [],
  push: (t) => {
    set((s) => ({ items: [...s.items.slice(-2), { ...t, id: nextId++ }] }));
  },
  dismiss: (id) => {
    set((s) => ({ items: s.items.filter((i) => i.id !== id) }));
  },
}));

/** Show a short notification. Errors that need action belong inline, not in a toast. */
export function toast(
  title: string,
  options: { description?: string; tone?: ToastTone } = {},
): void {
  useToasts.getState().push({
    title,
    tone: options.tone ?? 'neutral',
    ...(options.description ? { description: options.description } : {}),
  });
}

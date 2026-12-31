import { create } from 'zustand';

export type ToastVariant = 'success' | 'info' | 'error';

export interface ToastItem {
  readonly id: string;
  readonly variant: ToastVariant;
  readonly message: string;
  readonly actionLabel?: string;
  readonly onAction?: () => void;
  readonly durationMs?: number;
}

export interface AddToastInput {
  readonly variant: ToastVariant;
  readonly message: string;
  readonly actionLabel?: string;
  readonly onAction?: () => void;
  readonly durationMs?: number;
}

const MAX_TOASTS = 3;
let toastSeq = 0;

export interface ToastStoreState {
  readonly toasts: readonly ToastItem[];
  addToast: (input: AddToastInput) => string;
  dismissToast: (id: string) => void;
  clearToasts: () => void;
}

export const useToastStore = create<ToastStoreState>()((set) => ({
  toasts: [],
  addToast: (input) => {
    toastSeq += 1;
    const id = `toast-${String(Date.now())}-${String(toastSeq)}`;
    const item: ToastItem = {
      id,
      variant: input.variant,
      message: input.message,
      ...(input.actionLabel ? { actionLabel: input.actionLabel } : {}),
      ...(input.onAction ? { onAction: input.onAction } : {}),
      ...(input.variant !== 'error' ? { durationMs: input.durationMs ?? 3000 } : {}),
    };
    set((state) => ({
      toasts: [...state.toasts.slice(-(MAX_TOASTS - 1)), item],
    }));
    return id;
  },
  dismissToast: (id) => {
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    }));
  },
  clearToasts: () => {
    set({ toasts: [] });
  },
}));

export function pushToast(input: AddToastInput): string {
  return useToastStore.getState().addToast(input);
}

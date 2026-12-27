import { create } from 'zustand';

export type ThemeMode = 'dark' | 'light';

export interface AppState {
  theme: ThemeMode;
  isSheetOpen: boolean;
  developerMode: boolean;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setSheetOpen: (open: boolean) => void;
  toggleSheet: () => void;
  setDeveloperMode: (enabled: boolean) => void;
  toggleDeveloperMode: () => void;
}

export const useAppStore = create<AppState>()((set) => ({
  theme: 'dark',
  isSheetOpen: false,
  developerMode: false,
  setTheme: (theme) => {
    set({ theme });
  },
  toggleTheme: () => {
    set((state) => ({ theme: state.theme === 'dark' ? 'light' : 'dark' }));
  },
  setSheetOpen: (isSheetOpen) => {
    set({ isSheetOpen });
  },
  toggleSheet: () => {
    set((state) => ({ isSheetOpen: !state.isSheetOpen }));
  },
  setDeveloperMode: (developerMode) => {
    set({ developerMode });
  },
  toggleDeveloperMode: () => {
    set((state) => ({ developerMode: !state.developerMode }));
  },
}));

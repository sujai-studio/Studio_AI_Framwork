import { create } from 'zustand';

export type ThemeMode = 'dark' | 'light';

const ONBOARDING_KEY = 'studio-ai.onboarding.v1';
const CLOUD_CONSENT_KEY = 'studio-ai.cloud-consent.v1';

function loadOnboardingDone(): boolean {
  if (typeof window === 'undefined') {
    return true;
  }
  try {
    return window.localStorage.getItem(ONBOARDING_KEY) === 'done';
  } catch {
    return false;
  }
}

function loadCloudConsent(): Record<string, boolean> {
  if (typeof window === 'undefined') {
    return {};
  }
  try {
    const raw = window.localStorage.getItem(CLOUD_CONSENT_KEY);
    if (!raw) {
      return {};
    }
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

export interface AppState {
  theme: ThemeMode;
  isSheetOpen: boolean;
  developerMode: boolean;
  hasCompletedOnboarding: boolean;
  cloudConsentByProvider: Readonly<Record<string, boolean>>;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setSheetOpen: (open: boolean) => void;
  toggleSheet: () => void;
  setDeveloperMode: (enabled: boolean) => void;
  toggleDeveloperMode: () => void;
  completeOnboarding: () => void;
  resetOnboarding: () => void;
  grantCloudConsent: (providerId: string) => void;
}

export const useAppStore = create<AppState>()((set) => ({
  theme: 'dark',
  isSheetOpen: false,
  developerMode: false,
  hasCompletedOnboarding: loadOnboardingDone(),
  cloudConsentByProvider: loadCloudConsent(),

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
  completeOnboarding: () => {
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(ONBOARDING_KEY, 'done');
      } catch {
        // Ignore storage error
      }
    }
    set({ hasCompletedOnboarding: true });
  },
  resetOnboarding: () => {
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(ONBOARDING_KEY);
      } catch {
        // Ignore storage error
      }
    }
    set({ hasCompletedOnboarding: false });
  },
  grantCloudConsent: (providerId) => {
    set((state) => {
      const next = { ...state.cloudConsentByProvider, [providerId]: true };
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(CLOUD_CONSENT_KEY, JSON.stringify(next));
        } catch {
          // Ignore storage error
        }
      }
      return { cloudConsentByProvider: next };
    });
  },
}));

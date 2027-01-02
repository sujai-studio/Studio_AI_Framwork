import { create } from 'zustand';

export type ThemeMode = 'dark' | 'light';
export type AppView = 'home' | 'chat';
export type AppScreen =
  | 'start'
  | 'conversation'
  | 'agents'
  | 'tools'
  | 'models'
  | 'memory'
  | 'history'
  | 'security'
  | 'settings';
export type RequestedDrawer = 'models' | 'chats' | 'settings' | null;

const ONBOARDING_KEY = 'studio-ai.onboarding.v1';
const CLOUD_CONSENT_KEY = 'studio-ai.cloud-consent.v1';
const USER_NAME_KEY = 'studio-ai.user-name.v2';
const NAME_PROMPTED_KEY = 'studio-ai.name-prompted.v2';
const EASY_READING_KEY = 'studio-ai.easy-reading.v2';
const THEME_KEY = 'studio-ai.theme.v2';
const BROWSER_MAX_STEPS_KEY = 'studio-ai.browser-max-steps.v1';
const TTS_VOICE_KEY = 'studio-ai.tts-voice.v3';
const STT_LANGUAGE_KEY = 'studio-ai.stt-language.v3';
const STT_MODEL_KEY = 'studio-ai.stt-model.v3';

export type SttLanguagePref = 'auto' | 'en' | 'ta';

function loadSttLanguage(): SttLanguagePref {
  if (typeof window === 'undefined') {
    return 'auto';
  }
  try {
    const raw = window.localStorage.getItem(STT_LANGUAGE_KEY);
    return raw === 'en' || raw === 'ta' ? raw : 'auto';
  } catch {
    return 'auto';
  }
}

function loadSttModelId(): string | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(STT_MODEL_KEY);
    return raw && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

function loadTtsVoiceId(): string | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(TTS_VOICE_KEY);
    return raw && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

function loadBrowserMaxSteps(): number {
  if (typeof window === 'undefined') {
    return 20;
  }
  try {
    const raw = window.localStorage.getItem(BROWSER_MAX_STEPS_KEY);
    const parsed = raw ? Number.parseInt(raw, 10) : 20;
    return Number.isFinite(parsed) ? Math.min(50, Math.max(1, parsed)) : 20;
  } catch {
    return 20;
  }
}

function saveBrowserMaxSteps(steps: number): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(BROWSER_MAX_STEPS_KEY, String(steps));
  } catch {
    // Ignore storage error
  }
}

function loadTheme(): ThemeMode {
  if (typeof window === 'undefined') {
    return 'dark';
  }
  try {
    const raw = window.localStorage.getItem(THEME_KEY);
    return raw === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

function saveTheme(theme: ThemeMode): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Ignore storage error
  }
}

function loadEasyReadingFont(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  try {
    return window.localStorage.getItem(EASY_READING_KEY) === 'true';
  } catch {
    return false;
  }
}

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

function loadUserName(): string {
  if (typeof window === 'undefined') {
    return '';
  }
  try {
    return window.localStorage.getItem(USER_NAME_KEY) ?? '';
  } catch {
    return '';
  }
}

function loadNamePrompted(): boolean {
  if (typeof window === 'undefined') {
    return true;
  }
  try {
    return window.localStorage.getItem(NAME_PROMPTED_KEY) === 'done';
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
  activeView: AppView;
  activeScreen: AppScreen;
  isSidebarOpen: boolean;
  isStageModeOpen: boolean;
  isSettingsOpen: boolean;
  memoryVersion: number;
  requestedDrawer: RequestedDrawer;
  isSearchChatsOpen: boolean;
  isSheetOpen: boolean;
  developerMode: boolean;
  easyReadingFont: boolean;
  hasCompletedOnboarding: boolean;
  userName: string;
  hasPromptedName: boolean;
  browserMaxSteps: number;
  ttsVoiceId: string | null;
  sttLanguage: SttLanguagePref;
  sttModelId: string | null;
  cloudConsentByProvider: Readonly<Record<string, boolean>>;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setActiveView: (view: AppView) => void;
  setActiveScreen: (screen: AppScreen) => void;
  toggleSidebar: () => void;
  setSidebarOpen: (open: boolean) => void;
  setStageModeOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  bumpMemoryVersion: () => void;
  requestDrawer: (drawer: RequestedDrawer) => void;
  setSearchChatsOpen: (open: boolean) => void;
  setSheetOpen: (open: boolean) => void;
  toggleSheet: () => void;
  setDeveloperMode: (enabled: boolean) => void;
  toggleDeveloperMode: () => void;
  toggleEasyReadingFont: () => void;
  setUserName: (name: string) => void;
  setBrowserMaxSteps: (steps: number) => void;
  setTtsVoiceId: (voiceId: string | null) => void;
  setSttLanguage: (language: SttLanguagePref) => void;
  setSttModelId: (modelId: string | null) => void;
  dismissNamePrompt: () => void;
  completeOnboarding: () => void;
  resetOnboarding: () => void;
  grantCloudConsent: (providerId: string) => void;
  revokeCloudConsent: (providerId: string) => void;
  revokeAllCloudConsents: () => void;
}

export const useAppStore = create<AppState>()((set) => ({
  theme: loadTheme(),
  activeView: 'home',
  activeScreen: 'start',
  isSidebarOpen: true,
  isStageModeOpen: false,
  isSettingsOpen: false,
  memoryVersion: 0,
  requestedDrawer: null,
  isSearchChatsOpen: false,
  isSheetOpen: false,
  developerMode: false,
  easyReadingFont: loadEasyReadingFont(),
  hasCompletedOnboarding: loadOnboardingDone(),
  userName: loadUserName(),
  hasPromptedName: loadNamePrompted(),
  browserMaxSteps: loadBrowserMaxSteps(),
  ttsVoiceId: loadTtsVoiceId(),
  sttLanguage: loadSttLanguage(),
  sttModelId: loadSttModelId(),
  cloudConsentByProvider: loadCloudConsent(),

  setTheme: (theme) => {
    saveTheme(theme);
    set({ theme });
  },
  toggleTheme: () => {
    set((state) => {
      const next: ThemeMode = state.theme === 'dark' ? 'light' : 'dark';
      saveTheme(next);
      return { theme: next };
    });
  },
  setActiveView: (activeView) => {
    set({
      activeView,
      activeScreen: activeView === 'home' ? 'start' : 'conversation',
    });
  },
  setActiveScreen: (activeScreen) => {
    set({
      activeScreen,
      activeView: activeScreen === 'conversation' ? 'chat' : 'home',
    });
  },
  toggleSidebar: () => {
    set((state) => ({ isSidebarOpen: !state.isSidebarOpen }));
  },
  setSidebarOpen: (isSidebarOpen) => {
    set({ isSidebarOpen });
  },
  setStageModeOpen: (isStageModeOpen) => {
    set({ isStageModeOpen });
  },
  setSettingsOpen: (isSettingsOpen) => {
    set({ isSettingsOpen });
  },
  bumpMemoryVersion: () => {
    set((state) => ({ memoryVersion: state.memoryVersion + 1 }));
  },
  requestDrawer: (requestedDrawer) => {
    set({ requestedDrawer });
  },
  setSearchChatsOpen: (isSearchChatsOpen) => {
    set({ isSearchChatsOpen });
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
  toggleEasyReadingFont: () => {
    set((state) => {
      const next = !state.easyReadingFont;
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(EASY_READING_KEY, String(next));
        } catch {
          // Ignore storage error
        }
      }
      return { easyReadingFont: next };
    });
  },
  setBrowserMaxSteps: (steps) => {
    const clamped = Math.min(50, Math.max(1, Math.round(steps)));
    saveBrowserMaxSteps(clamped);
    set({ browserMaxSteps: clamped });
  },
  setTtsVoiceId: (voiceId) => {
    const clean = voiceId && voiceId.trim() ? voiceId.trim() : null;
    if (typeof window !== 'undefined') {
      try {
        if (clean) {
          window.localStorage.setItem(TTS_VOICE_KEY, clean);
        } else {
          window.localStorage.removeItem(TTS_VOICE_KEY);
        }
      } catch {
        // Ignore storage error
      }
    }
    set({ ttsVoiceId: clean });
  },
  setSttLanguage: (language) => {
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(STT_LANGUAGE_KEY, language);
      } catch {
        // Ignore storage error
      }
    }
    set({ sttLanguage: language });
  },
  setSttModelId: (modelId) => {
    const clean = modelId && modelId.trim() ? modelId.trim() : null;
    if (typeof window !== 'undefined') {
      try {
        if (clean) {
          window.localStorage.setItem(STT_MODEL_KEY, clean);
        } else {
          window.localStorage.removeItem(STT_MODEL_KEY);
        }
      } catch {
        // Ignore storage error
      }
    }
    set({ sttModelId: clean });
  },
  setUserName: (rawName) => {
    const userName = rawName.trim();
    if (typeof window !== 'undefined') {
      try {
        if (userName) {
          window.localStorage.setItem(USER_NAME_KEY, userName);
        } else {
          window.localStorage.removeItem(USER_NAME_KEY);
        }
        window.localStorage.setItem(NAME_PROMPTED_KEY, 'done');
      } catch {
        // Ignore storage error
      }
    }
    set({ userName, hasPromptedName: true });
  },
  dismissNamePrompt: () => {
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(NAME_PROMPTED_KEY, 'done');
      } catch {
        // Ignore storage error
      }
    }
    set({ hasPromptedName: true });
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
  revokeCloudConsent: (providerId) => {
    set((state) => {
      const next = Object.fromEntries(
        Object.entries(state.cloudConsentByProvider).filter(([key]) => key !== providerId),
      );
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
  revokeAllCloudConsents: () => {
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(CLOUD_CONSENT_KEY);
      } catch {
        // Ignore storage error
      }
    }
    set({ cloudConsentByProvider: {} });
  },
}));

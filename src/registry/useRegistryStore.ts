import { create } from 'zustand';
import {
  deleteProviderKey,
  hasProviderKey,
  isTauriRuntime,
  listProviderModels,
  setProviderKey,
  testProviderConnection,
} from '../adapters';
import {
  getPresetMeta,
  type ConnectionTestResult,
  type ProviderConfig,
  type ProviderModel,
  type ProviderPreset,
} from '../core';
import { filterManifests, type Manifest, type ManifestType } from './manifest';
import { SAMPLE_MANIFESTS } from './sampleManifests';
import { toCustomToolManifest, useCustomToolsStore } from './useCustomToolsStore';

const PROVIDERS_STORAGE_KEY = 'studio-ai.providers.v1';
const MANIFESTS_ENABLED_STORAGE_KEY = 'studio-ai.manifests-enabled.v1';

function loadSavedManifestFlags(): Record<string, boolean> {
  if (typeof window === 'undefined') {
    return {};
  }
  try {
    const raw = window.localStorage.getItem(MANIFESTS_ENABLED_STORAGE_KEY);
    if (!raw) {
      return {};
    }
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return {};
    }
    const flags: Record<string, boolean> = {};
    for (const [key, val] of Object.entries(parsed)) {
      if (typeof val === 'boolean') {
        flags[key] = val;
      }
    }
    return flags;
  } catch {
    return {};
  }
}

export function loadInitialManifests(): Manifest[] {
  const saved = loadSavedManifestFlags();
  const base = SAMPLE_MANIFESTS.map((m) => {
    const flag = saved[m.id];
    return !m.comingSoon && flag !== undefined ? { ...m, enabled: flag } : m;
  });
  const custom = useCustomToolsStore.getState().customTools.map((tool) => {
    const flag = saved[tool.id];
    return toCustomToolManifest(flag !== undefined ? { ...tool, enabled: flag } : tool);
  });
  return [...base, ...custom];
}

function saveManifestFlags(manifests: readonly Manifest[]): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    const flags: Record<string, boolean> = {};
    for (const m of manifests) {
      if (!m.comingSoon) {
        flags[m.id] = m.enabled;
      }
    }
    window.localStorage.setItem(MANIFESTS_ENABLED_STORAGE_KEY, JSON.stringify(flags));
  } catch {
    // Ignore storage quota errors
  }
}

export type ModelSyncStatus = 'idle' | 'loading' | 'ready' | 'error';

export const DEFAULT_PROVIDERS: readonly ProviderConfig[] = [
  {
    id: 'ollama-local',
    name: 'Ollama (Local)',
    preset: 'ollama',
    kind: 'ollama',
    baseUrl: 'http://localhost:11434',
    isLocal: true,
    enabled: true,
    hasKey: false,
  },
];

function loadSavedProviders(): ProviderConfig[] {
  if (typeof window === 'undefined') {
    return [...DEFAULT_PROVIDERS];
  }
  try {
    const raw = window.localStorage.getItem(PROVIDERS_STORAGE_KEY);
    if (!raw) {
      return [...DEFAULT_PROVIDERS];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return [...DEFAULT_PROVIDERS];
    }
    return parsed.filter(
      (p): p is ProviderConfig =>
        typeof p === 'object' &&
        p !== null &&
        typeof (p as ProviderConfig).id === 'string' &&
        typeof (p as ProviderConfig).baseUrl === 'string',
    );
  } catch {
    return [...DEFAULT_PROVIDERS];
  }
}

function saveProviders(providers: readonly ProviderConfig[]): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    // Only metadata is saved; API keys stay exclusively in the OS keychain.
    const sanitized = providers.map(({ hasKey, ...rest }) => ({
      ...rest,
      hasKey,
    }));
    window.localStorage.setItem(PROVIDERS_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota errors
  }
}

export interface AddProviderInput {
  name: string;
  preset: ProviderPreset;
  baseUrl: string;
  apiKey?: string;
}

export interface UpdateProviderInput {
  id: string;
  name: string;
  preset?: ProviderPreset;
  baseUrl: string;
  enabled: boolean;
  apiKey?: string;
}

export interface RegistryStoreState {
  manifests: readonly Manifest[];
  providers: readonly ProviderConfig[];
  providerModels: readonly ProviderModel[];
  modelsStatus: ModelSyncStatus;
  modelsError: string | null;
  registerManifest: (manifest: Manifest) => void;
  unregisterManifest: (id: string) => void;
  toggleManifest: (id: string) => void;
  setManifestEnabled: (id: string, enabled: boolean) => void;
  getByType: (type: ManifestType) => Manifest[];
  searchByType: (type: ManifestType, query: string) => Manifest[];
  addProvider: (input: AddProviderInput) => Promise<ProviderConfig>;
  updateProvider: (input: UpdateProviderInput) => Promise<void>;
  removeProvider: (id: string) => Promise<void>;
  clearProviderKey: (id: string) => Promise<void>;
  testProvider: (id: string) => Promise<ConnectionTestResult>;
  refreshAllModels: () => Promise<void>;
}

export const useRegistryStore = create<RegistryStoreState>()((set, get) => ({
  manifests: loadInitialManifests(),
  providers: loadSavedProviders(),
  providerModels: [],
  modelsStatus: 'idle',
  modelsError: null,

  registerManifest: (manifest) => {
    set((state) => {
      const exists = state.manifests.some((item) => item.id === manifest.id);
      const next = exists
        ? state.manifests.map((item) => (item.id === manifest.id ? manifest : item))
        : [...state.manifests, manifest];
      saveManifestFlags(next);
      return { manifests: next };
    });
  },

  unregisterManifest: (id) => {
    set((state) => {
      const next = state.manifests.filter((item) => item.id !== id);
      saveManifestFlags(next);
      return { manifests: next };
    });
  },

  toggleManifest: (id) => {
    set((state) => {
      const target = state.manifests.find((item) => item.id === id);
      const next = state.manifests.map((item) =>
        item.id === id && !item.comingSoon ? { ...item, enabled: !item.enabled } : item,
      );
      if (target && id.startsWith('tool.custom.')) {
        useCustomToolsStore.getState().setCustomToolEnabled(id, !target.enabled);
      }
      saveManifestFlags(next);
      return { manifests: next };
    });
  },

  setManifestEnabled: (id, enabled) => {
    set((state) => {
      const next = state.manifests.map((item) =>
        item.id === id && !item.comingSoon ? { ...item, enabled } : item,
      );
      saveManifestFlags(next);
      return { manifests: next };
    });
  },

  getByType: (type) => get().manifests.filter((item) => item.type === type),

  searchByType: (type, query) => filterManifests(get().manifests, type, query),

  addProvider: async (input) => {
    const meta = getPresetMeta(input.preset);
    const id = `${input.preset}-${String(Date.now())}`;
    const trimmedKey = input.apiKey?.trim() ?? '';

    if (trimmedKey.length > 0) {
      await setProviderKey(id, trimmedKey);
    }

    const config: ProviderConfig = {
      id,
      name: input.name.trim() || meta.label,
      preset: input.preset,
      kind: meta.kind,
      baseUrl: input.baseUrl.trim() || meta.defaultBaseUrl,
      isLocal: meta.isLocal,
      enabled: true,
      hasKey: trimmedKey.length > 0,
    };

    set((state) => {
      const next = [...state.providers, config];
      saveProviders(next);
      return { providers: next };
    });

    return config;
  },

  updateProvider: async (input) => {
    const trimmedKey = input.apiKey?.trim() ?? '';
    let keySaved = false;

    if (trimmedKey.length > 0) {
      await setProviderKey(input.id, trimmedKey);
      keySaved = true;
    } else {
      keySaved = await hasProviderKey(input.id).catch(() => false);
    }

    set((state) => {
      const next = state.providers.map((p) => {
        if (p.id !== input.id) {
          return p;
        }
        const meta = input.preset ? getPresetMeta(input.preset) : null;
        return {
          ...p,
          name: input.name.trim() || p.name,
          ...(meta
            ? {
                preset: meta.preset,
                kind: meta.kind,
                isLocal: meta.isLocal,
              }
            : {}),
          baseUrl: input.baseUrl.trim() || p.baseUrl,
          enabled: input.enabled,
          hasKey: keySaved,
        };
      });
      saveProviders(next);
      return { providers: next };
    });
  },

  removeProvider: async (id) => {
    if (isTauriRuntime()) {
      await deleteProviderKey(id);
    }
    set((state) => {
      const nextProviders = state.providers.filter((p) => p.id !== id);
      const nextModels = state.providerModels.filter((m) => m.providerId !== id);
      saveProviders(nextProviders);
      return {
        providers: nextProviders,
        providerModels: nextModels,
      };
    });
  },

  clearProviderKey: async (id) => {
    await deleteProviderKey(id);
    set((state) => {
      const next = state.providers.map((p) => (p.id === id ? { ...p, hasKey: false } : p));
      saveProviders(next);
      return { providers: next };
    });
  },

  testProvider: async (id) => {
    const provider = get().providers.find((p) => p.id === id);
    if (!provider) {
      return {
        ok: false,
        status: 'error',
        message: 'Provider not found.',
        model_count: 0,
      };
    }
    return testProviderConnection(provider.kind, provider.baseUrl, provider.id);
  },

  refreshAllModels: async () => {
    const enabledProviders = get().providers.filter((p) => p.enabled);
    if (enabledProviders.length === 0) {
      set({
        providerModels: [],
        modelsStatus: 'error',
        modelsError: 'No enabled providers. Add or enable a provider below.',
      });
      return;
    }

    set({ modelsStatus: 'loading', modelsError: null });

    const allModels: ProviderModel[] = [];
    const errors: string[] = [];

    const settled = await Promise.allSettled(
      enabledProviders.map(async (provider) => {
        const keyPresent = await hasProviderKey(provider.id).catch(() => provider.hasKey);
        if (keyPresent !== provider.hasKey) {
          set((state) => {
            const next = state.providers.map((p) =>
              p.id === provider.id ? { ...p, hasKey: keyPresent } : p,
            );
            saveProviders(next);
            return { providers: next };
          });
        }

        const rawModels = await listProviderModels(provider.kind, provider.baseUrl, provider.id);
        return rawModels.map((item): ProviderModel => ({
          id: item.id,
          name: item.name,
          providerId: provider.id,
          providerName: provider.name,
          kind: provider.kind,
          baseUrl: provider.baseUrl,
          isLocal: provider.isLocal,
          capabilities: item.capabilities,
        }));
      }),
    );

    settled.forEach((res, idx) => {
      const provider = enabledProviders[idx];
      if (res.status === 'fulfilled') {
        allModels.push(...res.value);
      } else {
        const msg = res.reason instanceof Error ? res.reason.message : 'Failed to load models.';
        errors.push(`${provider?.name ?? 'Provider'}: ${msg}`);
      }
    });

    if (allModels.length === 0) {
      set({
        providerModels: [],
        modelsStatus: 'error',
        modelsError:
          errors[0] ?? 'No models available. Check that your local server or API key is ready.',
      });
      return;
    }

    set({
      providerModels: allModels,
      modelsStatus: 'ready',
      modelsError: errors.length > 0 ? errors.join(' | ') : null,
    });
  },
}));

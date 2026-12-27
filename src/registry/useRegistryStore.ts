import { create } from 'zustand';
import {
  deleteProviderKey,
  hasProviderKey,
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

const PROVIDERS_STORAGE_KEY = 'studio-ai.providers.v1';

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
  manifests: SAMPLE_MANIFESTS,
  providers: loadSavedProviders(),
  providerModels: [],
  modelsStatus: 'idle',
  modelsError: null,

  registerManifest: (manifest) => {
    set((state) => {
      const exists = state.manifests.some((item) => item.id === manifest.id);
      if (exists) {
        return {
          manifests: state.manifests.map((item) => (item.id === manifest.id ? manifest : item)),
        };
      }
      return { manifests: [...state.manifests, manifest] };
    });
  },

  toggleManifest: (id) => {
    set((state) => ({
      manifests: state.manifests.map((item) =>
        item.id === id ? { ...item, enabled: !item.enabled } : item,
      ),
    }));
  },

  setManifestEnabled: (id, enabled) => {
    set((state) => ({
      manifests: state.manifests.map((item) => (item.id === id ? { ...item, enabled } : item)),
    }));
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
      const next = state.providers.map((p) =>
        p.id === input.id
          ? {
              ...p,
              name: input.name.trim() || p.name,
              baseUrl: input.baseUrl.trim() || p.baseUrl,
              enabled: input.enabled,
              hasKey: keySaved,
            }
          : p,
      );
      saveProviders(next);
      return { providers: next };
    });
  },

  removeProvider: async (id) => {
    await deleteProviderKey(id).catch(() => undefined);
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

    for (const provider of enabledProviders) {
      try {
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
        for (const item of rawModels) {
          allModels.push({
            id: item.id,
            name: item.name,
            providerId: provider.id,
            providerName: provider.name,
            kind: provider.kind,
            baseUrl: provider.baseUrl,
            isLocal: provider.isLocal,
            capabilities: item.capabilities,
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to load models.';
        errors.push(`${provider.name}: ${msg}`);
      }
    }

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

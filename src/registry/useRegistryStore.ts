import { create } from 'zustand';
import { listOllamaModels, ollamaModelsToManifests } from '../adapters';
import { filterManifests, type Manifest, type ManifestType } from './manifest';
import { SAMPLE_MANIFESTS } from './sampleManifests';

export type OllamaSyncStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface RegistryStoreState {
  manifests: readonly Manifest[];
  ollamaStatus: OllamaSyncStatus;
  ollamaError: string | null;
  registerManifest: (manifest: Manifest) => void;
  toggleManifest: (id: string) => void;
  setManifestEnabled: (id: string, enabled: boolean) => void;
  getByType: (type: ManifestType) => Manifest[];
  searchByType: (type: ManifestType, query: string) => Manifest[];
  refreshOllamaModels: (baseUrl?: string) => Promise<void>;
}

export const useRegistryStore = create<RegistryStoreState>()((set, get) => ({
  manifests: SAMPLE_MANIFESTS,
  ollamaStatus: 'idle',
  ollamaError: null,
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
  refreshOllamaModels: async (baseUrl) => {
    set({ ollamaStatus: 'loading', ollamaError: null });

    try {
      const models = await listOllamaModels(baseUrl);

      set((state) => {
        const nonModelManifests = state.manifests.filter((item) => item.type !== 'models');

        if (models.length === 0) {
          return {
            manifests: nonModelManifests,
            ollamaStatus: 'error',
            ollamaError:
              "No Ollama models installed. Run 'ollama pull <model>' to install a model.",
          };
        }

        const ollamaManifests = ollamaModelsToManifests(models, state.manifests);
        return {
          manifests: [...nonModelManifests, ...ollamaManifests],
          ollamaStatus: 'ready',
          ollamaError: null,
        };
      });
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Ollama is not running at http://localhost:11434. Start Ollama and try again.';

      set((state) => ({
        manifests: state.manifests.filter((item) => item.type !== 'models'),
        ollamaStatus: 'error',
        ollamaError: message,
      }));
    }
  },
}));

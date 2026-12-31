import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as adapters from '../adapters';
import { useAppStore } from '../store';
import { DEFAULT_PROVIDERS, SAMPLE_MANIFESTS, useAgentStore, useRegistryStore } from './index';

describe('Registry and persistence stores', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
    vi.spyOn(adapters, 'hasProviderKey').mockResolvedValue(false);
    useRegistryStore.setState({
      manifests: SAMPLE_MANIFESTS,
      providers: [...DEFAULT_PROVIDERS],
      providerModels: [],
      modelsStatus: 'idle',
      modelsError: null,
    });
  });

  it('updates provider preset, kind, and isLocal when editing provider type', async () => {
    const created = await useRegistryStore.getState().addProvider({
      name: 'Custom OpenAI',
      preset: 'openai',
      baseUrl: 'https://api.openai.com/v1',
    });

    await useRegistryStore.getState().updateProvider({
      id: created.id,
      name: 'Local Ollama',
      preset: 'ollama',
      baseUrl: 'http://localhost:11434',
      enabled: true,
    });

    const updated = useRegistryStore.getState().providers.find((p) => p.id === created.id);
    expect(updated?.preset).toBe('ollama');
    expect(updated?.kind).toBe('ollama');
    expect(updated?.isLocal).toBe(true);
  });

  it('persists theme and newly created/deleted activeAgentId to localStorage', () => {
    useAppStore.getState().setTheme('light');
    expect(window.localStorage.getItem('studio-ai.theme.v2')).toBe('light');

    const created = useAgentStore.getState().createAgent({
      name: 'Persisted Agent',
      instructions: 'Stay active.',
      model: null,
      allowedTools: ['get_studio_status'],
    });
    expect(window.localStorage.getItem('studio-ai.active-agent.v1')).toBe(created.id);

    useAgentStore.getState().deleteAgent(created.id);
    expect(window.localStorage.getItem('studio-ai.active-agent.v1')).not.toBe(created.id);
  });
});

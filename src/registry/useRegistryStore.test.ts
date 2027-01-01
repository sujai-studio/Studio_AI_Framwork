import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as adapters from '../adapters';
import { AgentsView } from '../dock';
import { useAppStore } from '../store';
import { DEFAULT_PROVIDERS, SAMPLE_MANIFESTS, useAgentStore, useRegistryStore } from './index';

describe('Registry and persistence stores', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
    vi.spyOn(adapters, 'hasProviderKey').mockResolvedValue(false);
    vi.spyOn(adapters, 'hasSearchApiKey').mockResolvedValue(false);
    vi.spyOn(adapters, 'getAllowedFolder').mockResolvedValue(null);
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

  it('creates, edits, activates, shows tool setup hints, and deletes agents in AgentsView', async () => {
    render(createElement(AgentsView));

    await waitFor(() => {
      expect(screen.getByText(/Needs Brave API key/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'New agent' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), {
      target: { value: 'Researcher' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('Saved')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Studio Assistant/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Use this agent' }));
    expect(useAgentStore.getState().activeAgentId).toBe('agent.default');

    fireEvent.click(screen.getByRole('button', { name: /Researcher/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete agent' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm delete' }));
    expect(useAgentStore.getState().agents.some((a) => a.name === 'Researcher')).toBe(false);
  });

  it('skips keychain deletion outside Tauri when removing a provider, and calls it inside Tauri', async () => {
    const deleteKeySpy = vi.spyOn(adapters, 'deleteProviderKey').mockResolvedValue(undefined);
    vi.spyOn(adapters, 'isTauriRuntime').mockReturnValue(false);

    const browserProvider = await useRegistryStore.getState().addProvider({
      name: 'Browser Provider',
      preset: 'openai',
      baseUrl: 'https://api.openai.com/v1',
    });

    await useRegistryStore.getState().removeProvider(browserProvider.id);
    expect(deleteKeySpy).not.toHaveBeenCalled();
    expect(useRegistryStore.getState().providers.some((p) => p.id === browserProvider.id)).toBe(
      false,
    );

    vi.spyOn(adapters, 'isTauriRuntime').mockReturnValue(true);
    const desktopProvider = await useRegistryStore.getState().addProvider({
      name: 'Desktop Provider',
      preset: 'openai',
      baseUrl: 'https://api.openai.com/v1',
    });

    await useRegistryStore.getState().removeProvider(desktopProvider.id);
    expect(deleteKeySpy).toHaveBeenCalledWith(desktopProvider.id);
    expect(useRegistryStore.getState().providers.some((p) => p.id === desktopProvider.id)).toBe(
      false,
    );
  });
});

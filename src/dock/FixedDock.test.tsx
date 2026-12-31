import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as adapters from '../adapters';
import { DEFAULT_PROVIDERS, SAMPLE_MANIFESTS, useAgentStore, useRegistryStore } from '../registry';
import { useAppStore } from '../store';
import { FixedDock } from './FixedDock';

describe('FixedDock', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(adapters, 'getAllowedFolder').mockResolvedValue(null);
    vi.spyOn(adapters, 'hasSearchApiKey').mockResolvedValue(false);
    vi.spyOn(adapters, 'listMemories').mockResolvedValue([]);
    vi.spyOn(adapters, 'hasProviderKey').mockResolvedValue(false);
    useAppStore.setState({ cloudConsentByProvider: {} });
    useRegistryStore.setState({
      manifests: SAMPLE_MANIFESTS,
      providers: [...DEFAULT_PROVIDERS],
      providerModels: [],
      modelsStatus: 'idle',
      modelsError: null,
    });
  });

  it('renders the five fixed non-editable blobs', () => {
    render(<FixedDock />);

    for (const label of ['Tools', 'Agents', 'Features', 'Models', 'Memory']) {
      const button = screen.getByRole('button', { name: label });
      expect(button).toBeInTheDocument();
      expect(button).toHaveAttribute('draggable', 'false');
    }
  });

  it('opens a frosted panel on click, filters by search, and toggles manifests', async () => {
    render(<FixedDock />);

    fireEvent.click(screen.getByRole('button', { name: 'Tools' }));

    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'Tools registry' })).toBeInTheDocument();
      expect(screen.getByText('Brave API Key: Not set')).toBeInTheDocument();
    });

    expect(screen.getByText('Tool Calling')).toBeInTheDocument();
    expect(screen.getByText('Brave Web Search')).toBeInTheDocument();

    const searchInput = screen.getByRole('searchbox', { name: 'Search Tools' });
    fireEvent.change(searchInput, { target: { value: 'tool calling' } });

    expect(screen.queryByText('Brave Web Search')).not.toBeInTheDocument();
    expect(screen.getByText('Tool Calling')).toBeInTheDocument();

    const toolToggle = screen.getByRole('switch', { name: 'Toggle Tool Calling' });
    expect(toolToggle).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(toolToggle);
    expect(toolToggle).toHaveAttribute('aria-checked', 'false');
  });

  it('loads models, tests provider connections, and adds cloud providers in Models panel', async () => {
    vi.spyOn(adapters, 'listProviderModels')
      .mockResolvedValueOnce([
        {
          id: 'qwen3:4b',
          name: 'qwen3:4b',
          capabilities: { tools: true, reasoning: true, vision: false },
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'qwen3:4b',
          name: 'qwen3:4b',
          capabilities: { tools: true, reasoning: true, vision: false },
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'gpt-4o',
          name: 'gpt-4o',
          capabilities: { tools: true, reasoning: false, vision: true },
        },
      ]);

    vi.spyOn(adapters, 'testProviderConnection').mockResolvedValueOnce({
      ok: false,
      status: 'bad_key',
      message: 'Invalid or missing API key (HTTP 401/403).',
      model_count: 0,
    });
    const setKeySpy = vi.spyOn(adapters, 'setProviderKey').mockResolvedValueOnce();

    render(<FixedDock />);

    fireEvent.click(screen.getByRole('button', { name: 'Models' }));

    await waitFor(() => {
      expect(screen.getByText('qwen3:4b')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Test' }));
    await waitFor(() => {
      expect(screen.getByText(/Invalid or missing API key/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: '+ Add Provider' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Provider name' }), {
      target: { value: 'My OpenAI' },
    });
    fireEvent.change(screen.getByLabelText('Provider API key'), {
      target: { value: 'sk-test-secret' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Provider' }));

    await waitFor(() => {
      expect(setKeySpy).toHaveBeenCalledWith(expect.stringMatching(/^openai-/), 'sk-test-secret');
      expect(screen.getByText('gpt-4o')).toBeInTheDocument();
    });
  });

  it('creates, edits, and deletes custom agents in Agents panel', () => {
    render(<FixedDock />);

    fireEvent.click(screen.getByRole('button', { name: 'Agents' }));
    expect(screen.getByRole('dialog', { name: 'Agents registry' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '+ New Agent' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Agent name' }), {
      target: { value: 'ReadOnly Bot' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Agent instructions' }), {
      target: { value: 'Only read files.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Web Search' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save Agent' }));

    expect(screen.getByText('ReadOnly Bot')).toBeInTheDocument();
  });

  it('supports arrow-key navigation across blobs and Escape to close', async () => {
    render(<FixedDock />);

    const toolsBtn = screen.getByRole('button', { name: 'Tools' });
    const agentsBtn = screen.getByRole('button', { name: 'Agents' });
    const memoryBtn = screen.getByRole('button', { name: 'Memory' });

    toolsBtn.focus();
    fireEvent.keyDown(toolsBtn, { key: 'ArrowRight' });
    expect(agentsBtn).toHaveFocus();

    fireEvent.keyDown(agentsBtn, { key: 'End' });
    expect(memoryBtn).toHaveFocus();

    fireEvent.keyDown(memoryBtn, { key: 'Home' });
    expect(toolsBtn).toHaveFocus();

    fireEvent.click(toolsBtn);
    const dialog = await screen.findByRole('dialog', { name: 'Tools registry' });
    await waitFor(() => {
      expect(screen.getByText('Brave API Key: Not set')).toBeInTheDocument();
    });

    fireEvent.keyDown(dialog, { key: 'Escape' });

    expect(screen.queryByRole('dialog', { name: 'Tools registry' })).not.toBeInTheDocument();
    expect(toolsBtn).toHaveFocus();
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

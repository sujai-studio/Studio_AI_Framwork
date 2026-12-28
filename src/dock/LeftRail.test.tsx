import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as adapters from '../adapters';
import { useChatStore } from '../chat';
import { DEFAULT_PROVIDERS, SAMPLE_MANIFESTS, useRegistryStore } from '../registry';
import { useAppStore } from '../store';
import { LeftRail } from './LeftRail';

describe('LeftRail', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(adapters, 'getAllowedFolder').mockResolvedValue(null);
    vi.spyOn(adapters, 'hasSearchApiKey').mockResolvedValue(false);
    vi.spyOn(adapters, 'listMemories').mockResolvedValue([]);
    vi.spyOn(adapters, 'hasProviderKey').mockResolvedValue(false);
    useAppStore.setState({
      cloudConsentByProvider: {},
      userName: '',
      developerMode: false,
      theme: 'dark',
    });
    useRegistryStore.setState({
      manifests: SAMPLE_MANIFESTS,
      providers: [...DEFAULT_PROVIDERS],
      providerModels: [],
      modelsStatus: 'idle',
      modelsError: null,
    });
    useChatStore.setState({
      threads: [
        { id: 't1', title: 'First thread', created_at: 1, updated_at: 1 },
        { id: 't2', title: 'Design notes', created_at: 2, updated_at: 2 },
      ],
      activeThreadId: 't1',
      messages: [
        { id: 'm1', role: 'user', content: 'Hello', createdAt: 1, status: 'complete' },
      ],
    });
  });

  it('renders all v2 rail items and opens Chats drawer with New chat creating a thread without deleting', async () => {
    render(<LeftRail />);

    for (const label of ['Home', 'Chats', 'Agents', 'Tools', 'Models', 'Memory', 'Features', 'Settings']) {
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
    }

    fireEvent.click(screen.getByRole('button', { name: 'Chats' }));
    expect(screen.getByRole('dialog', { name: 'Chats drawer' })).toBeInTheDocument();
    expect(screen.getByText('First thread')).toBeInTheDocument();
    expect(screen.getByText('Design notes')).toBeInTheDocument();

    const beforeCount = useChatStore.getState().threads.length;
    fireEvent.click(screen.getByRole('button', { name: 'New chat' }));

    await waitFor(() => {
      expect(useChatStore.getState().threads.length).toBe(beforeCount + 1);
    });
  });

  it('supports arrow-key navigation, Escape to close with focus restore, and outside click to close', async () => {
    render(
      <div>
        <LeftRail />
        <button type="button">Outside</button>
      </div>,
    );

    const homeBtn = screen.getByRole('button', { name: 'Home' });
    const chatsBtn = screen.getByRole('button', { name: 'Chats' });
    const toolsBtn = screen.getByRole('button', { name: 'Tools' });

    homeBtn.focus();
    fireEvent.keyDown(homeBtn, { key: 'ArrowDown' });
    expect(chatsBtn).toHaveFocus();

    fireEvent.click(toolsBtn);
    const drawer = await screen.findByRole('dialog', { name: 'Tools drawer' });
    await waitFor(() => {
      expect(screen.getByText('Brave API Key: Not set')).toBeInTheDocument();
    });

    fireEvent.keyDown(drawer, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Tools drawer' })).not.toBeInTheDocument();
    expect(toolsBtn).toHaveFocus();

    fireEvent.click(toolsBtn);
    expect(await screen.findByRole('dialog', { name: 'Tools drawer' })).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Outside' }));
    expect(screen.queryByRole('dialog', { name: 'Tools drawer' })).not.toBeInTheDocument();
  });
});

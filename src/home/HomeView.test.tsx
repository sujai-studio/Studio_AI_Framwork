import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useChatStore } from '../chat';
import { DEFAULT_PROVIDERS, useRegistryStore } from '../registry';
import { useAppStore } from '../store';
import { getTimeGreeting } from './greeting';
import { HomeView } from './HomeView';
import { SearchChatsModal } from './SearchChatsModal';

describe('HomeView & SearchChatsModal', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useAppStore.setState({
      theme: 'dark',
      activeView: 'home',
      activeScreen: 'start',
      userName: 'Alex',
      isSearchChatsOpen: false,
      isStageModeOpen: false,
      requestedDrawer: null,
    });
    useRegistryStore.setState({
      providers: [...DEFAULT_PROVIDERS],
      providerModels: [
        {
          id: 'llama3.2',
          name: 'llama3.2',
          kind: 'ollama',
          baseUrl: 'http://localhost:11434',
          providerId: 'ollama-local',
          providerName: 'Ollama',
          isLocal: true,
          capabilities: { tools: true, reasoning: true, vision: false },
        },
      ],
      modelsStatus: 'ready',
      modelsError: null,
    });
    useChatStore.setState({
      threads: [
        { id: 't1', title: 'Project Kickoff', created_at: 1, updated_at: 1 },
        { id: 't2', title: 'Design Notes', created_at: 2, updated_at: 2 },
      ],
      activeThreadId: 't1',
      messages: [],
      activeModel: 'ollama-local::llama3.2',
      isStreaming: false,
    });
  });

  it('computes time-based greetings accurately', () => {
    expect(getTimeGreeting(new Date(2026, 0, 1, 8, 30))).toBe('Good morning');
    expect(getTimeGreeting(new Date(2026, 0, 1, 14, 0))).toBe('Good afternoon');
    expect(getTimeGreeting(new Date(2026, 0, 1, 20, 0))).toBe('Good evening');
    expect(getTimeGreeting(new Date(2026, 0, 1, 2, 0))).toBe('Good evening');
  });

  it('fills composer on quick-start card click without sending, and shows Coming soon on Attach', () => {
    render(<HomeView />);

    expect(screen.getByText(/Good (morning|afternoon|evening), Alex/)).toBeInTheDocument();
    expect(screen.getByText('What would you like to do?')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Attach/ })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /Plan a project/i }));
    const input = screen.getByRole('textbox', { name: 'Ask anything' });
    expect(input).toHaveValue(
      'Break down milestones, owners, and open technical risks for my next project.',
    );
    expect(useAppStore.getState().activeScreen).toBe('start');
  });

  it('sends on Enter and switches to conversation view, while Shift+Enter adds a newline', () => {
    const sendSpy = vi.fn().mockResolvedValue(undefined);
    useChatStore.setState({ sendMessage: sendSpy });

    render(<HomeView />);
    const input = screen.getByRole('textbox', { name: 'Ask anything' });

    fireEvent.change(input, { target: { value: 'Hello Studio' } });
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    expect(sendSpy).not.toHaveBeenCalled();

    fireEvent.keyDown(input, { key: 'Enter', shiftKey: false });
    expect(sendSpy).toHaveBeenCalledWith('Hello Studio');
    expect(useAppStore.getState().activeScreen).toBe('conversation');
  });

  it('navigates to Models screen when Connect a model is clicked offline', () => {
    useRegistryStore.setState({
      providerModels: [],
      modelsStatus: 'ready',
      modelsError: null,
    });

    render(<HomeView />);
    fireEvent.click(screen.getByRole('button', { name: 'Connect a model' }));
    expect(useAppStore.getState().activeScreen).toBe('models');
  });

  it('filters threads in SearchChatsModal with keyboard navigation and Enter', async () => {
    const selectSpy = vi.fn().mockResolvedValue(undefined);
    useChatStore.setState({ selectThread: selectSpy });
    useAppStore.setState({ isSearchChatsOpen: true });

    render(<SearchChatsModal />);

    const searchInput = screen.getByRole('searchbox', { name: 'Search chats by title' });
    fireEvent.change(searchInput, { target: { value: 'Design' } });
    expect(screen.queryByText('Project Kickoff')).not.toBeInTheDocument();
    expect(screen.getByText('Design Notes')).toBeInTheDocument();

    fireEvent.keyDown(searchInput, { key: 'Enter' });
    await waitFor(() => {
      expect(selectSpy).toHaveBeenCalledWith('t2');
      expect(useAppStore.getState().activeView).toBe('chat');
    });
  });

  it('does not send on Enter while IME composition is active', () => {
    const sendSpy = vi.fn().mockResolvedValue(undefined);
    useChatStore.setState({ sendMessage: sendSpy });

    render(<HomeView />);
    const input = screen.getByRole('textbox', { name: 'Ask anything' });
    fireEvent.change(input, { target: { value: 'வணக்கம்' } });
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });

    expect(sendSpy).not.toHaveBeenCalled();
  });
});

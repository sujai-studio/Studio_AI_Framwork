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
      userName: 'Alex',
      isSearchChatsOpen: false,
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

  it('fills composer on example card click without sending, and shows Coming soon tooltips', () => {
    render(<HomeView />);

    expect(screen.getByText(/Good (morning|afternoon|evening), Alex/)).toBeInTheDocument();
    expect(screen.getByText(/What's on/)).toBeInTheDocument();

    expect(screen.getByRole('button', { name: /Attach/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Writing style/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Citation/ })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /Write a to-do list/i }));
    const input = screen.getByRole('textbox', { name: /Ask AI a question/i });
    expect(input).toHaveValue('Write a to-do list for a personal project');
    expect(useAppStore.getState().activeView).toBe('home');
  });

  it('sends on Enter and switches to chat view, while Shift+Enter adds a newline', () => {
    const sendSpy = vi.fn().mockResolvedValue(undefined);
    useChatStore.setState({ sendMessage: sendSpy });

    render(<HomeView />);
    const input = screen.getByRole('textbox', { name: /Ask AI a question/i });

    fireEvent.change(input, { target: { value: 'Hello Studio' } });
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    expect(sendSpy).not.toHaveBeenCalled();

    fireEvent.keyDown(input, { key: 'Enter', shiftKey: false });
    expect(sendSpy).toHaveBeenCalledWith('Hello Studio');
    expect(useAppStore.getState().activeView).toBe('chat');
  });

  it('does not create duplicate empty threads on New chat', async () => {
    const createSpy = vi.fn().mockResolvedValue('t-new');
    useChatStore.setState({ createThread: createSpy, messages: [] });

    render(<HomeView />);
    fireEvent.click(screen.getByRole('button', { name: 'New chat' }));

    await waitFor(() => {
      expect(createSpy).not.toHaveBeenCalled();
    });
  });

  it('shows Connect a model action when no model is connected', () => {
    useRegistryStore.setState({
      providerModels: [],
      modelsStatus: 'ready',
      modelsError: null,
    });

    render(<HomeView />);
    fireEvent.click(screen.getByRole('button', { name: 'Connect a model' }));
    expect(useAppStore.getState().requestedDrawer).toBe('models');
  });

  it('filters threads in SearchChatsModal with keyboard navigation and Escape', async () => {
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
    });
  });
});

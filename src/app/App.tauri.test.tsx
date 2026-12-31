import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatMessageRecord, ChatThreadRecord } from '../adapters';
import { useChatStore } from '../chat';
import { DEFAULT_AGENT, type ProviderModel } from '../core';
import { DEFAULT_PROVIDERS, useAgentStore, useRegistryStore } from '../registry';
import { useAppStore } from '../store';
import { App } from './App';

type ChunkPayload = {
  request_id: string;
  delta: string;
  thinking_delta: string;
  tool_calls: unknown[];
  done: boolean;
  done_reason?: string | null;
};

type ChunkListener = (event: { payload: ChunkPayload }) => void;

const listeners = new Map<string, Set<ChunkListener>>();
let dbThreads: ChatThreadRecord[] = [];
let dbMessages = new Map<string, ChatMessageRecord[]>();
let mockModels: Array<{ id: string; name: string; capabilities: ProviderModel['capabilities'] }> =
  [];
let chatHandler: ((request: { request_id: string; model: string }) => Promise<unknown>) | null =
  null;
const invokeCalls: Array<{ cmd: string; args: unknown }> = [];

function emitChunk(payload: ChunkPayload): void {
  const set = listeners.get('ollama://chat-chunk');
  if (!set) {
    return;
  }
  for (const cb of set) {
    cb({ payload });
  }
}

vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (cmd: string, args: Record<string, unknown> = {}): Promise<unknown> => {
    invokeCalls.push({ cmd, args });
    switch (cmd) {
      case 'chat_list_threads': {
        await Promise.resolve();
        return [...dbThreads].sort((a, b) => b.updated_at - a.updated_at);
      }
      case 'chat_create_thread': {
        const id = typeof args.id === 'string' ? args.id : 'thread';
        const title =
          typeof args.title === 'string' && args.title.length > 0 ? args.title : 'New Chat';
        const now = Date.now();
        const rec: ChatThreadRecord = { id, title, created_at: now, updated_at: now };
        dbThreads = [rec, ...dbThreads.filter((t) => t.id !== id)];
        if (!dbMessages.has(id)) {
          dbMessages.set(id, []);
        }
        return rec;
      }
      case 'chat_get_messages': {
        const threadId = typeof args.threadId === 'string' ? args.threadId : '';
        // Simulate real async SQLite IPC delay slightly slower than synchronous UI mount
        await new Promise((resolve) => setTimeout(resolve, 15));
        return [...(dbMessages.get(threadId) ?? [])];
      }
      case 'chat_upsert_message': {
        const msg = args.message as ChatMessageRecord;
        await Promise.resolve();
        const existing = dbMessages.get(msg.thread_id) ?? [];
        const next = existing.some((m) => m.id === msg.id)
          ? existing.map((m) => (m.id === msg.id ? msg : m))
          : [...existing, msg];
        dbMessages.set(msg.thread_id, next);
        return null;
      }
      case 'chat_clear_thread': {
        const threadId = String(args.threadId);
        dbMessages.set(threadId, []);
        return null;
      }
      case 'chat_rename_thread': {
        const id = String(args.id);
        const title = String(args.title);
        dbThreads = dbThreads.map((t) => (t.id === id ? { ...t, title } : t));
        return null;
      }
      case 'chat_delete_thread': {
        const id = String(args.id);
        dbThreads = dbThreads.filter((t) => t.id !== id);
        dbMessages.delete(id);
        return null;
      }
      case 'chat_migrate_legacy':
        return null;
      case 'memory_list':
        return [];
      case 'memory_search':
        await new Promise((resolve) => setTimeout(resolve, 5));
        return [];
      case 'get_allowed_folder':
        return null;
      case 'has_search_api_key':
        return false;
      case 'has_provider_key':
      case 'provider_has_key':
        return false;
      case 'provider_list_models':
        return mockModels;
      case 'provider_chat': {
        const req = args.request as { request_id: string; model: string };
        if (chatHandler) {
          return chatHandler(req);
        }
        return {
          content: 'Default reply',
          thinking: '',
          tool_calls: [],
          done_reason: 'stop',
        };
      }
      case 'cancel_chat':
        return null;
      default:
        return null;
    }
  },
}));

vi.mock('@tauri-apps/api/event', () => ({
  listen: (eventName: string, cb: ChunkListener): Promise<() => void> => {
    let set = listeners.get(eventName);
    if (!set) {
      set = new Set<ChunkListener>();
      listeners.set(eventName, set);
    }
    set.add(cb);
    return Promise.resolve(() => {
      set.delete(cb);
    });
  },
}));

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    setTheme: vi.fn().mockResolvedValue(undefined),
    minimize: vi.fn().mockResolvedValue(undefined),
    toggleMaximize: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
  }),
}));

describe('App with mocked Tauri runtime (Phase 1 sending & data regressions)', () => {
  beforeEach(() => {
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    window.localStorage.clear();
    Element.prototype.scrollIntoView = vi.fn();

    listeners.clear();
    dbThreads = [];
    dbMessages = new Map();
    invokeCalls.length = 0;
    mockModels = [
      {
        id: 'llama3.2',
        name: 'llama3.2',
        capabilities: { tools: true, reasoning: false, vision: false },
      },
    ];
    chatHandler = null;

    useAppStore.setState({
      theme: 'dark',
      activeView: 'home',
      activeScreen: 'start',
      isSidebarOpen: true,
      isStageModeOpen: false,
      isSettingsOpen: false,
      isSearchChatsOpen: false,
      isSheetOpen: false,
      developerMode: false,
      easyReadingFont: false,
      hasCompletedOnboarding: true,
      hasPromptedName: true,
      userName: '',
      cloudConsentByProvider: {},
    });

    useRegistryStore.setState({
      providers: [...DEFAULT_PROVIDERS],
      providerModels: [],
      modelsStatus: 'idle',
      modelsError: null,
    });

    useAgentStore.setState({
      agents: [DEFAULT_AGENT],
      activeAgentId: DEFAULT_AGENT.id,
    });

    useChatStore.setState({
      threads: [],
      activeThreadId: null,
      messages: [],
      activeModel: null,
      deepThinking: false,
      isSending: false,
      isStreaming: false,
      isSlowLoading: false,
      hasInitialized: false,
      activeRunId: 0,
      activeStreamRequestId: null,
      pendingApproval: null,
      pendingCloudConsent: null,
    });
  });

  afterEach(() => {
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
    vi.restoreAllMocks();
  });

  it('CRIT-01: preserves user message and streamed reply when sending from Home screen', async () => {
    dbThreads = [{ id: 'empty-home', title: 'New Chat', created_at: 100, updated_at: 100 }];
    dbMessages.set('empty-home', []);

    chatHandler = async (req) => {
      await new Promise((resolve) => setTimeout(resolve, 25));
      emitChunk({
        request_id: req.request_id,
        delta: 'Hello ',
        thinking_delta: '',
        tool_calls: [],
        done: false,
      });
      emitChunk({
        request_id: req.request_id,
        delta: 'Studio!',
        thinking_delta: '',
        tool_calls: [],
        done: true,
      });
      return {
        content: 'Hello Studio!',
        thinking: '',
        tool_calls: [],
        done_reason: 'stop',
      };
    };

    render(<App />);

    await waitFor(() => {
      expect(useRegistryStore.getState().providerModels).toHaveLength(1);
      expect(useChatStore.getState().hasInitialized).toBe(true);
    });

    const input = screen.getByRole('textbox', { name: 'Ask anything' });
    fireEvent.change(input, { target: { value: 'Hello from Home' } });
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: false });

    await waitFor(() => {
      const log = screen.getByRole('log', { name: 'Chat messages' });
      expect(within(log).getByText('Hello from Home')).toBeInTheDocument();
      expect(within(log).getByText('Hello Studio!')).toBeInTheDocument();
    });

    await waitFor(() => {
      const saved = dbMessages.get('empty-home') ?? [];
      expect(saved.map((m) => m.content)).toEqual(['Hello from Home', 'Hello Studio!']);
    });
  });

  it('CRIT-01b: preserves Home message even if sent before startup initializeChatStore finishes', async () => {
    dbThreads = [{ id: 'slow-init-thread', title: 'New Chat', created_at: 100, updated_at: 100 }];
    dbMessages.set('slow-init-thread', []);

    chatHandler = () =>
      Promise.resolve({
        content: 'Fast reply during slow init',
        thinking: '',
        tool_calls: [],
        done_reason: 'stop',
      });

    render(<App />);

    await waitFor(() => {
      expect(useRegistryStore.getState().providerModels).toHaveLength(1);
    });

    // Deliberately send BEFORE initializeChatStore finishes
    const input = screen.getByRole('textbox', { name: 'Ask anything' });
    fireEvent.change(input, { target: { value: 'Race boot prompt' } });
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: false });

    await waitFor(() => {
      expect(useChatStore.getState().hasInitialized).toBe(true);
      const log = screen.getByRole('log', { name: 'Chat messages' });
      expect(within(log).getByText('Race boot prompt')).toBeInTheDocument();
      expect(within(log).getByText('Fast reply during slow init')).toBeInTheDocument();
    });

    const threadId = useChatStore.getState().activeThreadId;
    expect(threadId).toBeTruthy();
    await waitFor(() => {
      const saved = dbMessages.get(threadId ?? '') ?? [];
      expect(saved.map((m) => m.content)).toEqual([
        'Race boot prompt',
        'Fast reply during slow init',
      ]);
    });
  });

  it('HIGH-04: creates a new thread when sending from Home instead of appending to an existing conversation', async () => {
    dbThreads = [{ id: 'old-thread', title: 'Yesterday Chat', created_at: 100, updated_at: 100 }];
    dbMessages.set('old-thread', [
      {
        id: 'old-u1',
        thread_id: 'old-thread',
        role: 'user',
        content: 'Old question',
        thinking: null,
        thinking_ms: null,
        status: 'complete',
        model: null,
        steps_json: null,
        created_at: 101,
      },
      {
        id: 'old-a1',
        thread_id: 'old-thread',
        role: 'assistant',
        content: 'Old answer',
        thinking: null,
        thinking_ms: null,
        status: 'complete',
        model: 'llama3.2',
        steps_json: null,
        created_at: 102,
      },
    ]);

    chatHandler = () =>
      Promise.resolve({
        content: 'Fresh Home reply',
        thinking: '',
        tool_calls: [],
        done_reason: 'stop',
      });

    render(<App />);

    await waitFor(() => {
      expect(useRegistryStore.getState().providerModels).toHaveLength(1);
    });
    const oldThreadBtn = await screen.findByRole('button', { name: /Yesterday Chat/i });

    // 1) Sending directly after cold launch on Home must create a brand-new thread
    const initialHomeInput = screen.getByRole('textbox', { name: 'Ask anything' });
    fireEvent.change(initialHomeInput, { target: { value: 'Cold boot Home prompt' } });
    fireEvent.keyDown(initialHomeInput, { key: 'Enter', shiftKey: false });

    await waitFor(() => {
      const log = screen.getByRole('log', { name: 'Chat messages' });
      expect(within(log).getByText('Cold boot Home prompt')).toBeInTheDocument();
      expect(within(log).getByText('Fresh Home reply')).toBeInTheDocument();
    });
    expect(screen.queryByText('Old question')).not.toBeInTheDocument();
    expect(dbMessages.get('old-thread')).toHaveLength(2);

    // 2) Opening old thread and returning via Studio AI brand button must also start a new thread on send
    fireEvent.click(oldThreadBtn);
    await waitFor(() => {
      expect(screen.getByText('Old answer')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Studio AI' }));
    const homeInput = screen.getByRole('textbox', { name: 'Ask anything' });
    fireEvent.change(homeInput, { target: { value: 'Brand new prompt' } });
    fireEvent.keyDown(homeInput, { key: 'Enter', shiftKey: false });

    await waitFor(() => {
      const log = screen.getByRole('log', { name: 'Chat messages' });
      expect(within(log).getByText('Brand new prompt')).toBeInTheDocument();
      expect(within(log).getByText('Fresh Home reply')).toBeInTheDocument();
    });

    expect(screen.queryByText('Old question')).not.toBeInTheDocument();
    expect(dbThreads.length).toBeGreaterThanOrEqual(3);
    expect(dbMessages.get('old-thread')).toHaveLength(2);
  });

  it('HIGH-02: prevents duplicate concurrent sends on rapid invocations during async pre-checks', async () => {
    let chatCalls = 0;
    chatHandler = async () => {
      chatCalls += 1;
      await new Promise((resolve) => setTimeout(resolve, 40));
      return {
        content: 'Single reply',
        thinking: '',
        tool_calls: [],
        done_reason: 'stop',
      };
    };

    render(<App />);
    await waitFor(() => {
      expect(useRegistryStore.getState().providerModels).toHaveLength(1);
    });

    await act(async () => {
      const p1 = useChatStore.getState().sendMessage('Double send test');
      const p2 = useChatStore.getState().sendMessage('Double send test');
      await Promise.all([p1, p2]);
    });

    expect(chatCalls).toBe(1);
    const userMsgs = useChatStore
      .getState()
      .messages.filter((m) => m.role === 'user' && m.content === 'Double send test');
    expect(userMsgs).toHaveLength(1);
  });

  it('HIGH-03: disables Retry while streaming, guards retryLast, and retries the targeted earlier turn when clicked', async () => {
    let resolvePending: ((value: unknown) => void) | null = null;
    let callCount = 0;

    dbThreads = [{ id: 't-retry', title: 'Multi-turn', created_at: 100, updated_at: 100 }];
    dbMessages.set('t-retry', [
      {
        id: 'u1',
        thread_id: 't-retry',
        role: 'user',
        content: 'Turn one prompt',
        thinking: null,
        thinking_ms: null,
        status: 'complete',
        model: null,
        steps_json: null,
        created_at: 101,
      },
      {
        id: 'a1',
        thread_id: 't-retry',
        role: 'assistant',
        content: 'Turn one reply',
        thinking: null,
        thinking_ms: null,
        status: 'complete',
        model: 'llama3.2',
        steps_json: null,
        created_at: 102,
      },
      {
        id: 'u2',
        thread_id: 't-retry',
        role: 'user',
        content: 'Turn two prompt',
        thinking: null,
        thinking_ms: null,
        status: 'complete',
        model: null,
        steps_json: null,
        created_at: 103,
      },
      {
        id: 'a2',
        thread_id: 't-retry',
        role: 'assistant',
        content: 'Turn two reply',
        thinking: null,
        thinking_ms: null,
        status: 'complete',
        model: 'llama3.2',
        steps_json: null,
        created_at: 104,
      },
    ]);

    chatHandler = () => {
      callCount += 1;
      if (callCount === 1) {
        return new Promise((resolve) => {
          resolvePending = resolve;
        });
      }
      return Promise.resolve({
        content: 'Regenerated turn one reply',
        thinking: '',
        tool_calls: [],
        done_reason: 'stop',
      });
    };

    render(<App />);

    await waitFor(() => {
      expect(useRegistryStore.getState().providerModels).toHaveLength(1);
    });

    const multiTurnBtn = await screen.findByRole('button', { name: /Multi-turn/i });
    fireEvent.click(multiTurnBtn);
    await waitFor(() => {
      expect(screen.getByText('Turn two reply')).toBeInTheDocument();
    });

    // Trigger turn 3 streaming
    const chatInput = screen.getByRole('textbox', { name: 'Chat message input' });
    fireEvent.change(chatInput, { target: { value: 'Turn three streaming' } });
    fireEvent.keyDown(chatInput, { key: 'Enter', shiftKey: false });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Stop generating' })).toBeInTheDocument();
      expect(callCount).toBe(1);
    });

    // Retry buttons must be disabled while streaming, and direct retryLast() must be ignored
    const retryButtonsDuringStream = screen.getAllByRole('button', { name: 'Retry' });
    for (const btn of retryButtonsDuringStream) {
      expect(btn).toBeDisabled();
    }
    await useChatStore.getState().retryLast();
    expect(callCount).toBe(1);

    // Resolve turn 3 stream
    act(() => {
      resolvePending?.({
        content: 'Turn three reply',
        thinking: '',
        tool_calls: [],
        done_reason: 'stop',
      });
    });

    await waitFor(() => {
      expect(screen.getByText('Turn three reply')).toBeInTheDocument();
    });

    // Retry the FIRST assistant reply specifically ("Turn one reply")
    const firstTurnArticle = screen.getByText('Turn one reply').closest('article');
    expect(firstTurnArticle).not.toBeNull();
    const firstRetry = within(firstTurnArticle as HTMLElement).getByRole('button', {
      name: 'Retry',
    });
    fireEvent.click(firstRetry);

    await waitFor(() => {
      expect(screen.getByText('Regenerated turn one reply')).toBeInTheDocument();
    });
    expect(screen.getByText('Turn one prompt')).toBeInTheDocument();
    expect(screen.queryByText('Turn two prompt')).not.toBeInTheDocument();
  });

  it('MED-07a: preserves user draft on Home when cloud consent is cancelled', async () => {
    mockModels = [
      {
        id: 'gpt-4o',
        name: 'gpt-4o',
        capabilities: { tools: true, reasoning: false, vision: true },
      },
    ];
    useRegistryStore.setState({
      providers: [
        {
          id: 'openai-cloud',
          name: 'OpenAI',
          preset: 'openai',
          kind: 'openai-compat',
          baseUrl: 'https://api.openai.com/v1',
          isLocal: false,
          enabled: true,
          hasKey: true,
        },
      ],
    });

    let chatCalled = false;
    chatHandler = () => {
      chatCalled = true;
      return Promise.resolve({
        content: 'Cloud reply received',
        thinking: '',
        tool_calls: [],
        done_reason: 'stop',
      });
    };

    render(<App />);

    await waitFor(() => {
      expect(useRegistryStore.getState().providerModels).toHaveLength(1);
    });

    const input = screen.getByRole('textbox', { name: 'Ask anything' });
    fireEvent.change(input, { target: { value: 'Keep my draft safe' } });
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: false });

    const consentDialog = await screen.findByRole('alertdialog', { name: 'Cloud consent' });
    fireEvent.click(within(consentDialog).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => {
      expect(screen.queryByRole('alertdialog', { name: 'Cloud consent' })).not.toBeInTheDocument();
    });

    expect(chatCalled).toBe(false);
    expect(useAppStore.getState().activeScreen).toBe('start');
    expect(screen.getByRole('textbox', { name: 'Ask anything' })).toHaveValue('Keep my draft safe');

    // Agree & Send clears Home draft, switches to conversation, and sends once
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Ask anything' }), {
      key: 'Enter',
      shiftKey: false,
    });
    const retryConsent = await screen.findByRole('alertdialog', { name: 'Cloud consent' });
    fireEvent.click(within(retryConsent).getByRole('button', { name: 'Agree & Send' }));

    await waitFor(() => {
      expect(useAppStore.getState().activeScreen).toBe('conversation');
      expect(screen.getByText('Cloud reply received')).toBeInTheDocument();
    });
    expect(chatCalled).toBe(true);
  });

  it('MED-07c: preserves composer draft and Reply chip in ChatPanel when cloud consent is cancelled', async () => {
    dbThreads = [{ id: 'cloud-chat', title: 'Cloud Chat', created_at: 100, updated_at: 100 }];
    dbMessages.set('cloud-chat', [
      {
        id: 'cu1',
        thread_id: 'cloud-chat',
        role: 'user',
        content: 'Initial local prompt',
        thinking: null,
        thinking_ms: null,
        status: 'complete',
        model: null,
        steps_json: null,
        created_at: 101,
      },
      {
        id: 'ca1',
        thread_id: 'cloud-chat',
        role: 'assistant',
        content: 'Previous assistant answer',
        thinking: null,
        thinking_ms: null,
        status: 'complete',
        model: 'gpt-4o',
        steps_json: null,
        created_at: 102,
      },
    ]);

    mockModels = [
      {
        id: 'gpt-4o',
        name: 'gpt-4o',
        capabilities: { tools: true, reasoning: false, vision: true },
      },
    ];
    useRegistryStore.setState({
      providers: [
        {
          id: 'openai-cloud',
          name: 'OpenAI',
          preset: 'openai',
          kind: 'openai-compat',
          baseUrl: 'https://api.openai.com/v1',
          isLocal: false,
          enabled: true,
          hasKey: true,
        },
      ],
    });

    let chatCalled = false;
    chatHandler = () => {
      chatCalled = true;
      return Promise.resolve({
        content: 'Followup cloud reply',
        thinking: '',
        tool_calls: [],
        done_reason: 'stop',
      });
    };

    render(<App />);
    await waitFor(() => {
      expect(useRegistryStore.getState().providerModels).toHaveLength(1);
    });

    fireEvent.click(await screen.findByRole('button', { name: /Cloud Chat/i }));
    await waitFor(() => {
      expect(screen.getByText('Previous assistant answer')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Reply' }));
    expect(screen.getByText(/Replying to: Previous assistant answer/i)).toBeInTheDocument();

    const chatInput = screen.getByRole('textbox', { name: 'Chat message input' });
    fireEvent.change(chatInput, { target: { value: 'Preserved followup text' } });
    fireEvent.keyDown(chatInput, { key: 'Enter', shiftKey: false });

    const consentDialog = await screen.findByRole('alertdialog', { name: 'Cloud consent' });
    fireEvent.click(within(consentDialog).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => {
      expect(screen.queryByRole('alertdialog', { name: 'Cloud consent' })).not.toBeInTheDocument();
    });

    expect(chatCalled).toBe(false);
    expect(screen.getByRole('textbox', { name: 'Chat message input' })).toHaveValue(
      'Preserved followup text',
    );
    expect(screen.getByText(/Replying to: Previous assistant answer/i)).toBeInTheDocument();
  });

  it('MED-07b: persists errored assistant replies to SQLite both on provider error and offline no-model state', async () => {
    dbThreads = [
      { id: 'err-thread', title: 'Error persistence', created_at: 100, updated_at: 100 },
    ];
    dbMessages.set('err-thread', []);

    chatHandler = () => Promise.reject(new Error('HTTP 500 server failure'));

    render(<App />);

    await waitFor(() => {
      expect(useRegistryStore.getState().providerModels).toHaveLength(1);
      expect(useChatStore.getState().hasInitialized).toBe(true);
    });

    const input = screen.getByRole('textbox', { name: 'Ask anything' });
    fireEvent.change(input, { target: { value: 'Trigger error reply' } });
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: false });

    await waitFor(() => {
      const log = screen.getByRole('log', { name: 'Chat messages' });
      expect(within(log).getByText(/HTTP 500 server failure/i)).toBeInTheDocument();
    });

    await waitFor(() => {
      const saved = dbMessages.get('err-thread') ?? [];
      expect(saved).toHaveLength(2);
      expect(saved[0]?.role).toBe('user');
      expect(saved[1]?.role).toBe('assistant');
      expect(saved[1]?.status).toBe('error');
    });
  });

  it('persists no-model error message when sending with zero models available without ChatPanel mount wipe', async () => {
    mockModels = [];
    dbThreads = [{ id: 'offline-thread', title: 'New Chat', created_at: 100, updated_at: 100 }];
    dbMessages.set('offline-thread', []);

    render(<App />);

    await waitFor(() => {
      expect(useRegistryStore.getState().modelsStatus).toBe('error');
      expect(useChatStore.getState().hasInitialized).toBe(true);
    });

    const input = screen.getByRole('textbox', { name: 'Ask anything' });
    fireEvent.change(input, { target: { value: 'Send offline' } });
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: false });

    await waitFor(() => {
      const log = screen.getByRole('log', { name: 'Chat messages' });
      expect(within(log).getByText('Send offline')).toBeInTheDocument();
      expect(within(log).getByText(/No model is connected or enabled/i)).toBeInTheDocument();
    });

    await waitFor(() => {
      const saved = dbMessages.get('offline-thread') ?? [];
      expect(saved).toHaveLength(2);
      expect(saved[1]?.status).toBe('error');
    });
  });
});

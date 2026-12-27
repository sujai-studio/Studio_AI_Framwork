import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as adapters from '../adapters';
import { SAMPLE_MANIFESTS, useRegistryStore } from '../registry';
import { useAppStore } from '../store';
import { ChatPanel } from './ChatPanel';
import { buildSystemPrompt, getShortFolderName } from './systemPrompt';
import { useChatStore } from './useChatStore';

describe('ChatPanel', () => {
  beforeEach(() => {
    window.localStorage.clear();
    Element.prototype.scrollIntoView = vi.fn();
    vi.restoreAllMocks();
    useAppStore.setState({ isSheetOpen: false });
    useRegistryStore.setState({
      manifests: [
        ...SAMPLE_MANIFESTS,
        {
          id: 'ollama.qwen3:4b',
          type: 'models',
          name: 'qwen3:4b',
          icon: 'cpu',
          permissions: ['model:local', 'ollama:chat'],
          settingsSchema: {},
          enabled: true,
        },
      ],
    });
    useChatStore.setState({
      messages: [],
      activeModel: 'qwen3:4b',
      deepThinking: false,
      isStreaming: false,
      activeRunId: 0,
      pendingApproval: null,
    });
  });

  it('renders welcome message with 3 clickable example tasks', () => {
    render(<ChatPanel />);

    expect(screen.getByText('Welcome to Studio AI')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Summarize what Studio AI can do' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Explain curl noise in 3 bullet points' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Check my Studio AI status' })).toBeInTheDocument();
  });

  it('sends on Enter, streams thinking + reply from Ollama, and saves history', async () => {
    vi.spyOn(adapters, 'chatWithOllama').mockImplementation((_req, onChunk) => {
      onChunk?.({
        request_id: 'r1',
        delta: '',
        thinking_delta: 'Reasoning step...',
        tool_calls: [],
        done: false,
      });
      onChunk?.({
        request_id: 'r1',
        delta: 'Hello from ',
        thinking_delta: '',
        tool_calls: [],
        done: false,
      });
      onChunk?.({
        request_id: 'r1',
        delta: 'Ollama!',
        thinking_delta: '',
        tool_calls: [],
        done: true,
      });
      return Promise.resolve({
        content: 'Hello from Ollama!',
        thinking: 'Reasoning step...',
        tool_calls: [],
        done_reason: 'stop',
      });
    });

    render(<ChatPanel />);

    const input = screen.getByRole('textbox', { name: 'Chat message input' });
    fireEvent.change(input, { target: { value: 'Hi there' } });
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: false });

    await waitFor(() => {
      expect(screen.getByText('Hi there')).toBeInTheDocument();
      expect(screen.getByText('Hello from Ollama!')).toBeInTheDocument();
      expect(screen.getByText('Reasoning step...')).toBeInTheDocument();
    });

    const saved = window.localStorage.getItem('studio-ai.chat-history.v1');
    expect(saved).toContain('Hello from Ollama!');
  });

  it('runs multi-step tool loop with user approval', async () => {
    vi.spyOn(adapters, 'listFolderFiles').mockResolvedValueOnce([
      { name: 'notes.md', path: 'notes.md', is_dir: false, size: 42 },
    ]);

    const chatSpy = vi
      .spyOn(adapters, 'chatWithOllama')
      .mockResolvedValueOnce({
        content: '',
        thinking: '',
        tool_calls: [{ function: { name: 'list_files', arguments: {} } }],
        done_reason: 'stop',
      })
      .mockResolvedValueOnce({
        content: 'I found notes.md in your folder.',
        thinking: '',
        tool_calls: [],
        done_reason: 'stop',
      });

    render(<ChatPanel />);

    const input = screen.getByRole('textbox', { name: 'Chat message input' });
    fireEvent.change(input, { target: { value: 'List my files' } });
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: false });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Approve' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));

    await waitFor(() => {
      expect(screen.getByText('I found notes.md in your folder.')).toBeInTheDocument();
    });

    expect(chatSpy).toHaveBeenCalledTimes(2);
  });

  it('explains errors clearly and supports Retry', async () => {
    const chatSpy = vi
      .spyOn(adapters, 'chatWithOllama')
      .mockRejectedValueOnce(
        new Error('Ollama is not running at http://localhost:11434. Start Ollama and try again.'),
      )
      .mockResolvedValueOnce({
        content: 'Recovered response',
        thinking: '',
        tool_calls: [],
        done_reason: 'stop',
      });

    render(<ChatPanel />);

    const input = screen.getByRole('textbox', { name: 'Chat message input' });
    fireEvent.change(input, { target: { value: 'Test prompt' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));

    await waitFor(() => {
      expect(screen.getByText(/couldn't connect to Ollama/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    await waitFor(() => {
      expect(screen.getByText('Recovered response')).toBeInTheDocument();
    });

    expect(chatSpy).toHaveBeenCalledTimes(2);
  });

  it('renders sanitized Markdown with code copy button and sends think: true for qwen3', async () => {
    const chatSpy = vi.spyOn(adapters, 'chatWithOllama').mockResolvedValueOnce({
      content: '## Heading\n\n**Bold** item\n\n```ts\nconst x = 1;\n```\n<script>alert(1)</script>',
      thinking: '',
      tool_calls: [],
      done_reason: 'stop',
    });

    render(<ChatPanel />);

    expect(screen.queryByRole('button', { name: 'Deep thinking' })).not.toBeInTheDocument();

    const input = screen.getByRole('textbox', { name: 'Chat message input' });
    fireEvent.change(input, { target: { value: 'Show markdown' } });
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: false });

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Heading' })).toBeInTheDocument();
      expect(screen.getByText('Bold')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Copy ts code' })).toBeInTheDocument();
    });

    expect(document.querySelector('script')).toBeNull();
    expect(chatSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        think: true,
        keep_alive: '15m',
      }),
      expect.any(Function),
      undefined,
      expect.any(String),
    );
  });

  it('calls cancelOllamaChat when Stop is clicked during streaming', async () => {
    const cancelSpy = vi.spyOn(adapters, 'cancelOllamaChat').mockResolvedValueOnce();
    vi.spyOn(adapters, 'chatWithOllama').mockImplementation(
      () =>
        new Promise(() => {
          // Keep pending until Stop is clicked
        }),
    );

    render(<ChatPanel />);

    const input = screen.getByRole('textbox', { name: 'Chat message input' });
    fireEvent.change(input, { target: { value: 'Long running prompt' } });
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: false });

    const stopButton = await screen.findByRole('button', { name: 'Stop generating' });
    fireEvent.click(stopButton);

    await waitFor(() => {
      expect(cancelSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByText('Stopped')).toBeInTheDocument();
    });
  });

  it('uses short folder name in system prompt without verbatim prefix and offers to clear legacy leaked history', () => {
    expect(getShortFolderName('\\\\?\\D:\\Projects\\Studio_AI')).toBe('Studio_AI');
    const prompt = buildSystemPrompt({
      activeModel: 'qwen3:4b',
      allowedFolder: '\\\\?\\D:\\Projects\\Studio_AI',
      hasSearchKey: false,
      toolsEnabled: true,
      memories: [],
    });
    expect(prompt).toContain('"Studio_AI"');
    expect(prompt).not.toContain('\\\\?\\');

    useChatStore.setState({
      messages: [
        {
          id: 'old-1',
          role: 'assistant',
          content: 'Okay, the user asked about the folder.',
          createdAt: 1,
          status: 'complete',
        },
      ],
    });

    render(<ChatPanel />);
    expect(
      screen.getByText('Older saved replies may include leaked reasoning.'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear old chat' }));
    expect(useChatStore.getState().messages).toHaveLength(0);
  });
});

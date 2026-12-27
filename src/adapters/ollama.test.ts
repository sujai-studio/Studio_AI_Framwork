import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chatWithOllama, listOllamaModels, ollamaModelsToManifests } from './ollama';

const mockInvoke = vi.fn();
const mockListen = vi.fn();

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => mockInvoke(...args) as Promise<unknown>,
}));

vi.mock('@tauri-apps/api/event', () => ({
  listen: (...args: unknown[]) => mockListen(...args) as Promise<() => void>,
}));

describe('ollama adapter', () => {
  beforeEach(() => {
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    mockInvoke.mockReset();
    mockListen.mockReset();
  });

  afterEach(() => {
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  });

  it('lists installed Ollama models via Tauri invoke', async () => {
    const models = [
      {
        name: 'llama3.2:latest',
        size: 2_147_483_648,
        details: { family: 'llama', parameter_size: '3.2B' },
      },
    ];
    mockInvoke.mockResolvedValueOnce(models);

    const result = await listOllamaModels();
    expect(mockInvoke).toHaveBeenCalledWith('ollama_list_models', { baseUrl: null });
    expect(result).toEqual(models);
  });

  it('surfaces a clear error when Ollama is not running', async () => {
    mockInvoke.mockRejectedValueOnce(
      'Ollama is not running at http://localhost:11434. Start Ollama and try again.',
    );

    await expect(listOllamaModels()).rejects.toThrow(
      'Ollama is not running at http://localhost:11434',
    );
  });

  it('streams chat chunks and tool calls and unlistens afterward', async () => {
    const unlisten = vi.fn();
    let capturedListener: ((event: { payload: unknown }) => void) | null = null;

    mockListen.mockImplementation((_event: string, cb: (event: { payload: unknown }) => void) => {
      capturedListener = cb;
      return Promise.resolve(unlisten);
    });

    mockInvoke.mockImplementation((_cmd: string, args: { request: { request_id: string } }) => {
      capturedListener?.({
        payload: {
          request_id: args.request.request_id,
          delta: 'Hello ',
          thinking_delta: '',
          tool_calls: [],
          done: false,
        },
      });
      return Promise.resolve({
        content: 'Hello world',
        thinking: '',
        tool_calls: [{ function: { name: 'get_time', arguments: {} } }],
        done_reason: 'stop',
      });
    });

    const chunks: string[] = [];
    const result = await chatWithOllama(
      {
        model: 'llama3.2:latest',
        messages: [{ role: 'user', content: 'Hi' }],
        tools: [
          {
            type: 'function',
            function: {
              name: 'get_time',
              description: 'Get current time',
              parameters: { type: 'object', properties: {} },
            },
          },
        ],
      },
      (chunk) => {
        chunks.push(chunk.delta);
      },
    );

    expect(chunks).toEqual(['Hello ']);
    expect(result.content).toBe('Hello world');
    expect(result.tool_calls).toHaveLength(1);
    expect(unlisten).toHaveBeenCalledTimes(1);
  });

  it('converts Ollama models into Manifest entries with no API key required', () => {
    const manifests = ollamaModelsToManifests([
      {
        name: 'qwen2.5-coder:7b',
        size: 4_831_838_208,
        details: { family: 'qwen2', parameter_size: '7.6B' },
      },
    ]);

    expect(manifests).toHaveLength(1);
    expect(manifests[0]?.id).toBe('ollama.qwen2.5-coder:7b');
    expect(manifests[0]?.type).toBe('models');
    expect(manifests[0]?.description).toContain('no API key');
    expect(manifests[0]?.permissions).toContain('ollama:tools');
  });
});

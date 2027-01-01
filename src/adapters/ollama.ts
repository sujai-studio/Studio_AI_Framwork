import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { Manifest } from '../registry/manifest';

export const OLLAMA_DEFAULT_BASE_URL = 'http://localhost:11434';

export interface OllamaModelDetails {
  format?: string | null;
  family?: string | null;
  parameter_size?: string | null;
  quantization_level?: string | null;
}

export interface OllamaModel {
  name: string;
  model?: string | null;
  modified_at?: string | null;
  size?: number | null;
  digest?: string | null;
  details?: OllamaModelDetails | null;
}

export interface OllamaToolFunctionCall {
  name: string;
  arguments: Record<string, unknown>;
}

export interface OllamaToolCall {
  id?: string;
  thought_signature?: string;
  function: OllamaToolFunctionCall;
}

export interface OllamaChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  thinking?: string;
  tool_calls?: OllamaToolCall[];
  tool_name?: string;
  tool_call_id?: string;
}

export interface OllamaToolFunctionDef {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface OllamaToolDefinition {
  type: 'function';
  function: OllamaToolFunctionDef;
}

export interface OllamaChatRequest {
  model: string;
  messages: OllamaChatMessage[];
  tools?: OllamaToolDefinition[];
  stream?: boolean;
  think?: boolean;
  keep_alive?: string;
  options?: Record<string, unknown>;
}

export interface OllamaChatChunkEvent {
  request_id: string;
  delta: string;
  thinking_delta: string;
  tool_calls: OllamaToolCall[];
  done: boolean;
  done_reason?: string | null;
}

export interface OllamaChatResult {
  content: string;
  thinking: string;
  tool_calls: OllamaToolCall[];
  done_reason?: string | null;
}

export function isTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    '__TAURI_INTERNALS__' in (window as unknown as Record<string, unknown>)
  );
}

function normalizeError(err: unknown): Error {
  if (err instanceof Error) {
    return err;
  }
  if (typeof err === 'string') {
    return new Error(err);
  }
  return new Error('Unknown Ollama adapter error.');
}

export async function listOllamaModels(baseUrl?: string): Promise<OllamaModel[]> {
  if (!isTauriRuntime()) {
    throw new Error('Ollama backend requires the Tauri desktop runtime (run `npm run tauri dev`).');
  }

  try {
    return await invoke<OllamaModel[]>('ollama_list_models', {
      baseUrl: baseUrl ?? null,
    });
  } catch (err) {
    throw normalizeError(err);
  }
}

export async function cancelOllamaChat(requestId: string): Promise<void> {
  if (!isTauriRuntime() || !requestId) {
    return;
  }
  try {
    await invoke('cancel_chat', { requestId });
  } catch {
    // Ignore if stream already finished
  }
}

export async function chatWithOllama(
  request: OllamaChatRequest,
  onChunk?: (chunk: OllamaChatChunkEvent) => void,
  baseUrl?: string,
  providedRequestId?: string,
): Promise<OllamaChatResult> {
  if (!isTauriRuntime()) {
    throw new Error('Ollama backend requires the Tauri desktop runtime (run `npm run tauri dev`).');
  }

  const requestId =
    providedRequestId ??
    (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${String(Date.now())}-${String(Math.random())}`);

  let unlisten: (() => void) | null = null;

  if (onChunk) {
    unlisten = await listen<OllamaChatChunkEvent>('ollama://chat-chunk', (event) => {
      if (event.payload.request_id === requestId) {
        onChunk(event.payload);
      }
    });
  }

  try {
    return await invoke<OllamaChatResult>('ollama_chat', {
      request: {
        request_id: requestId,
        ...request,
      },
      baseUrl: baseUrl ?? null,
    });
  } catch (err) {
    throw normalizeError(err);
  } finally {
    if (unlisten) {
      unlisten();
    }
  }
}

function formatBytesToGb(size?: number | null): string | null {
  if (typeof size !== 'number' || size <= 0) {
    return null;
  }
  const gb = size / (1024 * 1024 * 1024);
  return `${gb.toFixed(1)} GB`;
}

export function ollamaModelsToManifests(
  models: readonly OllamaModel[],
  previousManifests: readonly Manifest[] = [],
): Manifest[] {
  const previousEnabledMap = new Map<string, boolean>(
    previousManifests.map((item) => [item.id, item.enabled]),
  );

  return models.map((model) => {
    const id = `ollama.${model.name}`;
    const sizeLabel = formatBytesToGb(model.size);
    const paramSize = model.details?.parameter_size ?? null;
    const family = model.details?.family ?? null;
    const metaParts = [family, paramSize, sizeLabel].filter(
      (part): part is string => typeof part === 'string' && part.length > 0,
    );

    return {
      id,
      type: 'models',
      name: model.name,
      icon: 'cpu',
      permissions: ['model:local', 'ollama:chat', 'ollama:tools'],
      settingsSchema: {
        temperature: {
          type: 'number',
          label: 'Temperature',
          defaultValue: 0.3,
        },
        stream: {
          type: 'boolean',
          label: 'Stream Responses',
          defaultValue: true,
        },
      },
      enabled: previousEnabledMap.get(id) ?? true,
      description:
        metaParts.length > 0
          ? `Ollama local (${metaParts.join(' • ')}) — no API key`
          : 'Ollama local model — no API key',
    };
  });
}

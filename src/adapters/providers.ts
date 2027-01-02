import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type {
  ConnectionTestResult,
  DetectedLocalProvider,
  ModelCapabilities,
  ProviderKind,
} from '../core';
import {
  isTauriRuntime,
  type OllamaChatChunkEvent,
  type OllamaChatMessage,
  type OllamaChatResult,
  type OllamaToolDefinition,
} from './ollama';

export interface RawProviderModelInfo {
  id: string;
  name: string;
  capabilities: ModelCapabilities;
}

export interface ProviderChatRequest {
  kind: ProviderKind;
  baseUrl: string;
  providerId: string;
  model: string;
  messages: OllamaChatMessage[];
  tools?: OllamaToolDefinition[];
  stream?: boolean;
  think?: boolean;
  keepAlive?: string;
  threadId?: string | null;
  attachmentIds?: string[];
  supportsVision?: boolean;
}

function assertTauri(): void {
  if (!isTauriRuntime()) {
    throw new Error('Provider backend requires the Tauri desktop runtime (run npm run tauri dev).');
  }
}

export async function setProviderKey(providerId: string, apiKey: string): Promise<void> {
  assertTauri();
  await invoke('provider_set_key', { providerId, apiKey });
}

export async function hasProviderKey(providerId: string): Promise<boolean> {
  if (!isTauriRuntime()) {
    return false;
  }
  return invoke<boolean>('provider_has_key', { providerId });
}

export async function deleteProviderKey(providerId: string): Promise<void> {
  assertTauri();
  await invoke('provider_delete_key', { providerId });
}

export async function testProviderConnection(
  kind: ProviderKind,
  baseUrl: string,
  providerId: string,
): Promise<ConnectionTestResult> {
  if (!isTauriRuntime()) {
    return {
      ok: false,
      status: 'offline',
      message: 'Desktop runtime required to test provider connections.',
      model_count: 0,
    };
  }
  return invoke<ConnectionTestResult>('provider_test_connection', {
    kind,
    baseUrl,
    providerId,
  });
}

export async function listProviderModels(
  kind: ProviderKind,
  baseUrl: string,
  providerId: string,
): Promise<RawProviderModelInfo[]> {
  assertTauri();
  return invoke<RawProviderModelInfo[]>('provider_list_models', {
    kind,
    baseUrl,
    providerId,
  });
}

export async function detectLocalProviders(): Promise<DetectedLocalProvider[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  return invoke<DetectedLocalProvider[]>('detect_local_providers');
}

export async function chatWithProvider(
  request: ProviderChatRequest,
  onChunk?: (chunk: OllamaChatChunkEvent) => void,
  providedRequestId?: string,
): Promise<OllamaChatResult> {
  assertTauri();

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
    return await invoke<OllamaChatResult>('provider_chat', {
      request: {
        request_id: requestId,
        kind: request.kind,
        base_url: request.baseUrl,
        provider_id: request.providerId,
        model: request.model,
        messages: request.messages,
        tools: request.tools,
        stream: request.stream,
        think: request.think,
        keep_alive: request.keepAlive,
        thread_id: request.threadId ?? null,
        attachment_ids: request.attachmentIds ?? null,
        supports_vision: request.supportsVision ?? null,
      },
    });
  } finally {
    if (unlisten) {
      unlisten();
    }
  }
}

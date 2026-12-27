import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from './ollama';

export interface ChatThreadRecord {
  id: string;
  title: string;
  created_at: number;
  updated_at: number;
}

export interface ChatMessageRecord {
  id: string;
  thread_id: string;
  role: string;
  content: string;
  thinking: string | null;
  thinking_ms: number | null;
  status: string;
  model: string | null;
  steps_json: string | null;
  created_at: number;
}

export interface LegacyChatMessageInput {
  id: string;
  role: string;
  content: string;
  thinking: string | null;
  thinking_ms: number | null;
  status: string;
  model: string | null;
  steps_json: string | null;
  created_at: number;
}

export async function chatListThreads(): Promise<ChatThreadRecord[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  return invoke<ChatThreadRecord[]>('chat_list_threads');
}

export async function chatCreateThread(id: string, title: string): Promise<ChatThreadRecord> {
  if (!isTauriRuntime()) {
    const now = Date.now();
    return { id, title, created_at: now, updated_at: now };
  }
  return invoke<ChatThreadRecord>('chat_create_thread', { id, title });
}

export async function chatRenameThread(id: string, title: string): Promise<void> {
  if (!isTauriRuntime()) {
    return;
  }
  await invoke('chat_rename_thread', { id, title });
}

export async function chatDeleteThread(id: string): Promise<void> {
  if (!isTauriRuntime()) {
    return;
  }
  await invoke('chat_delete_thread', { id });
}

export async function chatGetMessages(threadId: string): Promise<ChatMessageRecord[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  return invoke<ChatMessageRecord[]>('chat_get_messages', { threadId });
}

export async function chatUpsertMessage(message: ChatMessageRecord): Promise<void> {
  if (!isTauriRuntime()) {
    return;
  }
  await invoke('chat_upsert_message', { message });
}

export async function chatClearThread(threadId: string): Promise<void> {
  if (!isTauriRuntime()) {
    return;
  }
  await invoke('chat_clear_thread', { threadId });
}

export async function chatMigrateLegacy(
  messages: LegacyChatMessageInput[],
): Promise<ChatThreadRecord | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  return invoke<ChatThreadRecord | null>('chat_migrate_legacy', { messages });
}

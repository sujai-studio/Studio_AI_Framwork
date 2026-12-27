import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from './ollama';

export interface MemoryRecord {
  id: number;
  key: string;
  content: string;
  created_at: number;
  updated_at: number;
}

function assertTauri(): void {
  if (!isTauriRuntime()) {
    throw new Error('SQLite memory requires the Tauri desktop runtime (run `npm run tauri dev`).');
  }
}

export async function listMemories(): Promise<MemoryRecord[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  return invoke<MemoryRecord[]>('memory_list');
}

export async function saveMemory(key: string, content: string): Promise<MemoryRecord> {
  assertTauri();
  return invoke<MemoryRecord>('memory_save', { key, content });
}

export async function updateMemory(
  id: number,
  key: string,
  content: string,
): Promise<MemoryRecord> {
  assertTauri();
  return invoke<MemoryRecord>('memory_update', { id, key, content });
}

export async function deleteMemory(id: number): Promise<void> {
  assertTauri();
  await invoke('memory_delete', { id });
}

export async function clearMemories(): Promise<void> {
  assertTauri();
  await invoke('memory_clear');
}

export async function searchMemories(query: string, limit = 6): Promise<MemoryRecord[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  return invoke<MemoryRecord[]>('memory_search', { query, limit });
}

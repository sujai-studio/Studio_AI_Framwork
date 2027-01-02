import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from './ollama';

export interface FileEntry {
  name: string;
  path: string;
  is_dir: boolean;
  size: number;
}

export interface WebSearchResult {
  title: string;
  url: string;
  description: string;
}

function assertTauri(): void {
  if (!isTauriRuntime()) {
    throw new Error('This tool requires the Tauri desktop runtime (run npm run tauri dev).');
  }
}

export async function pickAllowedFolder(): Promise<string | null> {
  assertTauri();
  return invoke<string | null>('pick_allowed_folder');
}

export async function clearAllowedFolder(): Promise<void> {
  assertTauri();
  await invoke('clear_allowed_folder');
}

export async function getAllowedFolder(): Promise<string | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  return invoke<string | null>('get_allowed_folder');
}

export async function listFolderFiles(subpath?: string, threadId?: string): Promise<FileEntry[]> {
  assertTauri();
  return invoke<FileEntry[]>('list_folder_files', {
    subpath: subpath ?? null,
    threadId: threadId ?? null,
  });
}

export async function readFolderFile(path: string, threadId?: string): Promise<string> {
  assertTauri();
  return invoke<string>('read_folder_file', { path, threadId: threadId ?? null });
}

export async function issueFileApprovalToken(
  action: 'write' | 'delete',
  path: string,
  content?: string,
): Promise<string> {
  assertTauri();
  return invoke<string>('issue_file_approval_token', {
    action,
    path,
    content: content ?? null,
  });
}

export async function writeFolderFile(
  path: string,
  content: string,
  approvalToken: string,
  threadId?: string,
): Promise<string> {
  assertTauri();
  return invoke<string>('write_folder_file', {
    path,
    content,
    approvalToken,
    threadId: threadId ?? null,
  });
}

export async function deleteFolderFile(
  path: string,
  approvalToken: string,
  threadId?: string,
): Promise<string> {
  assertTauri();
  return invoke<string>('delete_folder_file', {
    path,
    approvalToken,
    threadId: threadId ?? null,
  });
}

export async function setSearchApiKey(apiKey: string): Promise<void> {
  assertTauri();
  await invoke('set_search_api_key', { apiKey });
}

export async function hasSearchApiKey(): Promise<boolean> {
  if (!isTauriRuntime()) {
    return false;
  }
  return invoke<boolean>('has_search_api_key');
}

export async function deleteSearchApiKey(): Promise<void> {
  assertTauri();
  await invoke('delete_search_api_key');
}

export async function webSearch(query: string, threadId?: string): Promise<WebSearchResult[]> {
  assertTauri();
  return invoke<WebSearchResult[]>('web_search', { query, threadId: threadId ?? null });
}

export async function checkChromeAvailable(): Promise<boolean> {
  if (!isTauriRuntime()) {
    return false;
  }
  return invoke<boolean>('check_chrome_available');
}

export async function openInChrome(url: string, threadId?: string): Promise<string> {
  assertTauri();
  return invoke<string>('open_in_chrome', { url, threadId: threadId ?? null });
}

export async function customHttpRequest(
  url: string,
  method: 'GET' | 'POST',
  body?: string,
  threadId?: string,
  actor?: 'user_approved' | 'user_direct',
): Promise<string> {
  assertTauri();
  return invoke<string>('custom_http_request', {
    url,
    method,
    body: body ?? null,
    threadId: threadId ?? null,
    actor: actor ?? null,
  });
}

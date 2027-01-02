import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from './ollama';

export interface BrowserElement {
  id: string;
  tag: string;
  role: string;
  label: string;
  inputType?: string;
  href?: string;
  sensitive: boolean;
}

export interface BrowserTabInfo {
  id: string;
  title: string;
  url: string;
}

export interface BrowserPageResult {
  action: string;
  url: string;
  title: string;
  textExcerpt: string;
  elements: BrowserElement[];
  tabs: BrowserTabInfo[];
  tabId: string;
  snapshotId: string;
  hasSensitiveForm: boolean;
  actionVerified: boolean;
  message: string;
}

function assertTauri(): void {
  if (!isTauriRuntime()) {
    throw new Error('Browser agent requires the Tauri desktop runtime (run npm run tauri dev).');
  }
}

export async function browserCheckAvailable(): Promise<boolean> {
  if (!isTauriRuntime()) {
    return false;
  }
  return invoke<boolean>('browser_check_available');
}

export async function browserStop(): Promise<void> {
  if (!isTauriRuntime()) {
    return;
  }
  await invoke('browser_stop');
}

export async function browserOpen(
  url: string,
  expectedUrl?: string,
  expectedSnapshotId?: string,
): Promise<BrowserPageResult> {
  assertTauri();
  return invoke<BrowserPageResult>('browser_open', {
    url,
    expectedUrl: expectedUrl ?? null,
    expectedSnapshotId: expectedSnapshotId ?? null,
  });
}

export async function browserSearch(query: string): Promise<BrowserPageResult> {
  assertTauri();
  return invoke<BrowserPageResult>('browser_search', { query });
}

export async function browserReadPage(
  expectedUrl?: string,
  expectedSnapshotId?: string,
): Promise<BrowserPageResult> {
  assertTauri();
  return invoke<BrowserPageResult>('browser_read_page', {
    expectedUrl: expectedUrl ?? null,
    expectedSnapshotId: expectedSnapshotId ?? null,
  });
}

export async function browserListElements(
  expectedUrl?: string,
  expectedSnapshotId?: string,
): Promise<BrowserPageResult> {
  assertTauri();
  return invoke<BrowserPageResult>('browser_list_elements', {
    expectedUrl: expectedUrl ?? null,
    expectedSnapshotId: expectedSnapshotId ?? null,
  });
}

export async function browserClick(
  elementId: string,
  expectedUrl?: string,
  expectedSnapshotId?: string,
): Promise<BrowserPageResult> {
  assertTauri();
  return invoke<BrowserPageResult>('browser_click', {
    elementId,
    expectedUrl: expectedUrl ?? null,
    expectedSnapshotId: expectedSnapshotId ?? null,
  });
}

export async function browserType(
  elementId: string,
  text: string,
  expectedUrl?: string,
  expectedSnapshotId?: string,
): Promise<BrowserPageResult> {
  assertTauri();
  return invoke<BrowserPageResult>('browser_type', {
    elementId,
    text,
    expectedUrl: expectedUrl ?? null,
    expectedSnapshotId: expectedSnapshotId ?? null,
  });
}

export async function browserSelect(
  elementId: string,
  value: string,
  expectedUrl?: string,
  expectedSnapshotId?: string,
): Promise<BrowserPageResult> {
  assertTauri();
  return invoke<BrowserPageResult>('browser_select', {
    elementId,
    value,
    expectedUrl: expectedUrl ?? null,
    expectedSnapshotId: expectedSnapshotId ?? null,
  });
}

export async function browserScroll(
  direction: 'up' | 'down',
  amount?: number,
  expectedUrl?: string,
  expectedSnapshotId?: string,
): Promise<BrowserPageResult> {
  assertTauri();
  return invoke<BrowserPageResult>('browser_scroll', {
    direction,
    amount: amount ?? null,
    expectedUrl: expectedUrl ?? null,
    expectedSnapshotId: expectedSnapshotId ?? null,
  });
}

export async function browserBack(
  expectedUrl?: string,
  expectedSnapshotId?: string,
): Promise<BrowserPageResult> {
  assertTauri();
  return invoke<BrowserPageResult>('browser_back', {
    expectedUrl: expectedUrl ?? null,
    expectedSnapshotId: expectedSnapshotId ?? null,
  });
}

export async function browserSwitchTab(tabId: string): Promise<BrowserPageResult> {
  assertTauri();
  return invoke<BrowserPageResult>('browser_switch_tab', { tabId });
}

export async function browserExtractData(
  selector?: string,
  expectedUrl?: string,
  expectedSnapshotId?: string,
): Promise<BrowserPageResult> {
  assertTauri();
  return invoke<BrowserPageResult>('browser_extract_data', {
    selector: selector ?? null,
    expectedUrl: expectedUrl ?? null,
    expectedSnapshotId: expectedSnapshotId ?? null,
  });
}

export async function browserSubmit(
  elementId?: string,
  expectedUrl?: string,
  expectedSnapshotId?: string,
): Promise<BrowserPageResult> {
  assertTauri();
  return invoke<BrowserPageResult>('browser_submit', {
    elementId: elementId ?? null,
    expectedUrl: expectedUrl ?? null,
    expectedSnapshotId: expectedSnapshotId ?? null,
  });
}

export async function browserDownload(
  url: string,
  expectedUrl?: string,
  expectedSnapshotId?: string,
): Promise<string> {
  assertTauri();
  return invoke<string>('browser_download', {
    url,
    expectedUrl: expectedUrl ?? null,
    expectedSnapshotId: expectedSnapshotId ?? null,
  });
}

export interface BrowserCookieInfo {
  name: string;
  domain: string;
  path: string;
  secure: boolean;
  httpOnly: boolean;
  sameSite: string;
  expiresMs: number | null;
  session: boolean;
}

export interface BrowserCookiesResult {
  cookies: BrowserCookieInfo[];
  profileExists: boolean;
  browserRunning: boolean;
}

export async function browserClose(): Promise<string> {
  assertTauri();
  return invoke<string>('browser_close');
}

export async function browserListCookies(): Promise<BrowserCookiesResult> {
  if (!isTauriRuntime()) {
    return { cookies: [], profileExists: false, browserRunning: false };
  }
  return invoke<BrowserCookiesResult>('browser_list_cookies');
}

export async function browserDeleteCookie(
  name: string,
  domain: string,
  path: string,
): Promise<string> {
  assertTauri();
  return invoke<string>('browser_delete_cookie', { name, domain, path });
}

export async function browserClearCookies(): Promise<string> {
  assertTauri();
  return invoke<string>('browser_clear_cookies');
}

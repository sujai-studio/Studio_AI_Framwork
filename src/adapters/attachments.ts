import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from './ollama';

export function formatAttachmentSize(bytes: number): string {
  if (bytes < 1024) {
    return `${String(bytes)} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export interface AttachmentPreview {
  id: string;
  name: string;
  kind: 'text' | 'code' | 'pdf' | 'docx' | 'image';
  mime: string;
  sizeBytes: number;
  sha256: string;
  charCount: number;
  truncated: boolean;
  warnings: string[];
  status: 'staged' | 'committed';
  createdAt: number;
}

export interface AttachmentStorageStats {
  totalBytes: number;
  fileCount: number;
  softLimitBytes: number;
  overSoftLimit: boolean;
}

export interface AttachmentGcResult {
  removedRows: number;
  removedFiles: number;
}

function assertTauri(): void {
  if (!isTauriRuntime()) {
    throw new Error('Attachments require the Tauri desktop runtime (run npm run tauri dev).');
  }
}

export async function attachmentPickAndStage(threadId?: string): Promise<AttachmentPreview[]> {
  assertTauri();
  return invoke<AttachmentPreview[]>('attachment_pick_and_stage', {
    threadId: threadId ?? null,
  });
}

export async function attachmentStageBytes(
  name: string,
  bytes: number[],
  threadId?: string,
): Promise<AttachmentPreview> {
  assertTauri();
  return invoke<AttachmentPreview>('attachment_stage_bytes', {
    name,
    bytes,
    threadId: threadId ?? null,
  });
}

export async function attachmentRemoveStaged(id: string): Promise<void> {
  assertTauri();
  await invoke('attachment_remove_staged', { id });
}

export async function attachmentListStaged(): Promise<AttachmentPreview[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  const res = await invoke<AttachmentPreview[] | null>('attachment_list_staged');
  return Array.isArray(res) ? res : [];
}

export async function attachmentGcOrphans(): Promise<AttachmentGcResult> {
  if (!isTauriRuntime()) {
    return { removedRows: 0, removedFiles: 0 };
  }
  return invoke<AttachmentGcResult>('attachment_gc_orphans');
}

export async function attachmentStorageStats(): Promise<AttachmentStorageStats> {
  if (!isTauriRuntime()) {
    return {
      totalBytes: 0,
      fileCount: 0,
      softLimitBytes: 500 * 1024 * 1024,
      overSoftLimit: false,
    };
  }
  return invoke<AttachmentStorageStats>('attachment_storage_stats');
}

export async function attachmentCommitToMessage(messageId: string, ids: string[]): Promise<void> {
  if (!isTauriRuntime() || ids.length === 0) {
    return;
  }
  await invoke('attachment_commit_to_message', { messageId, ids });
}

export async function attachmentListForMessage(messageId: string): Promise<AttachmentPreview[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  const res = await invoke<AttachmentPreview[] | null>('attachment_list_for_message', {
    messageId,
  });
  return Array.isArray(res) ? res : [];
}

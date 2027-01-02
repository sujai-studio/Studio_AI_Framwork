import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from './ollama';

export type AuditCategory =
  | 'model'
  | 'approval'
  | 'file'
  | 'network'
  | 'browser'
  | 'memory'
  | 'security'
  | 'error'
  | 'system';

export type AuditActor =
  'user_approved' | 'user_denied' | 'user_direct' | 'automatic' | 'policy_blocked';

export type AuditStatus = 'success' | 'denied' | 'blocked' | 'error';

export type RetentionDays = 7 | 30 | 90;

export interface AuditEventRecord {
  id: number;
  timestampMs: number;
  category: string;
  eventType: string;
  actor: string;
  status: string;
  threadId: string | null;
  threadTitle: string | null;
  threadDeleted: boolean;
  model: string | null;
  isLocal: boolean | null;
  destinationHost: string | null;
  targetPath: string | null;
  bytesSent: number | null;
  bytesReceived: number | null;
  durationMs: number | null;
  summary: string;
  errorCode: string | null;
}

export interface AuditMeta {
  retentionDays: number;
  maxEvents: number;
  recordingStartedAt: number;
  lastPrunedAt: number | null;
  lastPrunedCount: number;
  prunedTotal: number;
  totalEvents: number;
}

export interface AuditChatOption {
  id: string;
  title: string;
}

export interface AuditListFilter {
  search?: string;
  dateRange?: string;
  threadId?: string;
  model?: string;
  category?: string;
  actor?: string;
  status?: string;
  limit?: number;
}

export interface AuditListResponse {
  items: AuditEventRecord[];
  totalMatching: number;
  meta: AuditMeta;
  availableModels: string[];
  availableChats: AuditChatOption[];
}

export interface DestinationStat {
  destinationHost: string;
  isLocal: boolean;
  requestCount: number;
  bytesSent: number;
  bytesReceived: number;
  blockedCount: number;
  lastSeenMs: number;
}

export interface ModelSharingStat {
  model: string;
  isLocal: boolean;
  requestCount: number;
  bytesSent: number;
  bytesReceived: number;
  lastSeenMs: number;
}

export interface SecuritySummary {
  meta: AuditMeta;
  blockedAndErrorCount: number;
  destinations: DestinationStat[];
  models: ModelSharingStat[];
}

export interface UiAuditDecisionInput {
  eventType:
    | 'approval.approved'
    | 'approval.denied'
    | 'consent.cloud_granted'
    | 'consent.cloud_revoked'
    | 'consent.all_revoked';
  threadId?: string | null;
  toolOrProvider: string;
  destinationHost?: string | null;
  targetPath?: string | null;
  model?: string | null;
  isLocal?: boolean | null;
}

const EMPTY_META: AuditMeta = {
  retentionDays: 90,
  maxEvents: 10000,
  recordingStartedAt: Date.now(),
  lastPrunedAt: null,
  lastPrunedCount: 0,
  prunedTotal: 0,
  totalEvents: 0,
};

export async function auditList(filter?: AuditListFilter): Promise<AuditListResponse> {
  if (!isTauriRuntime()) {
    return {
      items: [],
      totalMatching: 0,
      meta: EMPTY_META,
      availableModels: [],
      availableChats: [],
    };
  }
  return invoke<AuditListResponse>('audit_list', { filter: filter ?? null });
}

export async function auditSecuritySummary(): Promise<SecuritySummary> {
  if (!isTauriRuntime()) {
    return {
      meta: EMPTY_META,
      blockedAndErrorCount: 0,
      destinations: [],
      models: [],
    };
  }
  return invoke<SecuritySummary>('audit_security_summary');
}

export async function auditSetRetention(retentionDays: RetentionDays): Promise<AuditMeta> {
  if (!isTauriRuntime()) {
    return { ...EMPTY_META, retentionDays };
  }
  return invoke<AuditMeta>('audit_set_retention', { retentionDays });
}

export async function auditClear(): Promise<AuditMeta> {
  if (!isTauriRuntime()) {
    return EMPTY_META;
  }
  return invoke<AuditMeta>('audit_clear');
}

export async function auditExport(format: 'json' | 'csv'): Promise<string | null> {
  if (!isTauriRuntime()) {
    throw new Error('Export requires the Tauri desktop runtime.');
  }
  return invoke<string | null>('audit_export', { format });
}

export async function auditRecordUiDecision(input: UiAuditDecisionInput): Promise<void> {
  if (!isTauriRuntime()) {
    return;
  }
  await invoke('audit_record_ui_decision', { input }).catch(() => undefined);
}

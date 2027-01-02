import { create } from 'zustand';
import {
  attachmentCommitToMessage,
  attachmentListForMessage,
  attachmentListStaged,
  attachmentPickAndStage,
  attachmentRemoveStaged,
  attachmentStageBytes,
  auditRecordUiDecision,
  browserCheckAvailable,
  browserStop,
  cancelOllamaChat,
  chatClearThread,
  chatCreateThread,
  chatDeleteThread,
  chatGetMessages,
  chatListThreads,
  chatMigrateLegacy,
  chatRenameThread,
  chatUpsertMessage,
  chatWithProvider,
  checkChromeAvailable,
  getAllowedFolder,
  hasSearchApiKey,
  issueFileApprovalToken,
  isTauriRuntime,
  searchMemories,
  type AttachmentPreview,
  type ChatMessageRecord,
  type ChatThreadRecord,
  type OllamaChatMessage,
  type OllamaToolCall,
} from '../adapters';
import type { ProviderModel } from '../core';
import { useOrbStore } from '../orb';
import {
  toCustomToolDefinition,
  useAgentStore,
  useCustomToolsStore,
  useRegistryStore,
} from '../registry';
import { useAppStore } from '../store';
import { isBrowserTool } from './browserTools';
import { buildSystemPrompt } from './systemPrompt';
import {
  describeToolAction,
  executeStudioTool,
  isManifestEnabled,
  isToolAllowedByManifests,
  STUDIO_TOOLS,
  toolRequiresApproval,
} from './toolRunner';

const STORAGE_KEY = 'studio-ai.chat-history.v1';
const MIGRATION_FLAG_KEY = 'studio-ai.chat-migrated.v1';
const MAX_TOOL_STEPS = 5;

export type ChatMessageStatus = 'complete' | 'streaming' | 'stopped' | 'error';

export type ToolStepStatus = 'pending_approval' | 'running' | 'done' | 'denied' | 'error';

export interface ToolStepRecord {
  id: string;
  name: string;
  description: string;
  status: ToolStepStatus;
  output?: string;
}

export interface PendingToolApproval {
  stepId: string;
  messageId: string;
  toolName: string;
  description: string;
  args: Record<string, unknown>;
  resolve: (approved: boolean) => void;
}

export interface PendingCloudConsent {
  providerId: string;
  providerName: string;
  modelName: string;
  resolve: (agreed: boolean) => void;
}

export interface PendingAttachmentCloudConsent {
  providerId: string;
  providerName: string;
  modelName: string;
  files: readonly AttachmentPreview[];
  resolve: (agreed: boolean) => void;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  thinking?: string;
  thinkingMs?: number;
  createdAt: number;
  status: ChatMessageStatus;
  model?: string;
  toolCalls?: OllamaToolCall[];
  steps?: ToolStepRecord[];
  attachments?: readonly AttachmentPreview[];
}

export interface ChatStoreState {
  threads: readonly ChatThreadRecord[];
  activeThreadId: string | null;
  messages: readonly ChatMessage[];
  stagedAttachments: readonly AttachmentPreview[];
  attachmentError: string | null;
  activeModel: string | null;
  deepThinking: boolean;
  isSending: boolean;
  isStreaming: boolean;
  isSlowLoading: boolean;
  hasInitialized: boolean;
  activeRunId: number;
  activeStreamRequestId: string | null;
  pendingApproval: PendingToolApproval | null;
  pendingCloudConsent: PendingCloudConsent | null;
  pendingAttachmentCloudConsent: PendingAttachmentCloudConsent | null;
  initializeChatStore: () => Promise<void>;
  selectThread: (threadId: string) => Promise<void>;
  createThread: (title?: string) => Promise<string>;
  startNewChat: () => Promise<string>;
  renameThread: (threadId: string, title: string) => Promise<void>;
  clearThread: (threadId: string) => Promise<void>;
  deleteThread: (threadId: string) => Promise<void>;
  setActiveModel: (model: string | null) => void;
  toggleDeepThinking: () => void;
  pickAndStageAttachments: () => Promise<void>;
  stageDroppedFiles: (files: readonly File[]) => Promise<void>;
  removeStagedAttachment: (id: string) => Promise<void>;
  clearAttachmentError: () => void;
  sendMessage: (rawText: string) => Promise<void>;
  stopStreaming: () => void;
  retryLast: (targetAssistantId?: string) => Promise<void>;
  editAndResendMessage: (messageId: string, newContent: string) => Promise<void>;
  clearHistory: () => void;
  clearAllHistory: () => Promise<void>;
  respondToApproval: (approved: boolean) => void;
  respondToCloudConsent: (agreed: boolean) => void;
  respondToAttachmentCloudConsent: (agreed: boolean) => void;
}

function loadSavedMessages(): ChatMessage[] {
  if (typeof window === 'undefined') {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed
      .filter(
        (item): item is ChatMessage =>
          typeof item === 'object' &&
          item !== null &&
          typeof (item as ChatMessage).id === 'string' &&
          ((item as ChatMessage).role === 'user' || (item as ChatMessage).role === 'assistant') &&
          typeof (item as ChatMessage).content === 'string',
      )
      .map((item) => ({
        ...item,
        status: item.status === 'streaming' ? 'stopped' : item.status,
      }));
  } catch {
    return [];
  }
}

function saveMessages(messages: readonly ChatMessage[]): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    // Never write attachment contents or metadata blobs into localStorage.
    const serializable = messages.map((msg) => {
      const rest = Object.fromEntries(
        Object.entries(msg).filter(([key]) => key !== 'attachments'),
      ) as Omit<ChatMessage, 'attachments'>;
      return {
        ...rest,
        status: msg.status === 'streaming' ? 'stopped' : msg.status,
      };
    });
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(serializable));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${String(Date.now())}-${String(Math.random())}`;
}

export function isQwen3Model(model: string | null): boolean {
  return typeof model === 'string' && /qwen3/i.test(model);
}

export function supportsThinkToggle(model: ProviderModel | string | null): boolean {
  if (!model) {
    return false;
  }
  const name = typeof model === 'string' ? model : model.id;
  if (isQwen3Model(name)) {
    return false;
  }
  if (typeof model === 'string') {
    return true;
  }
  return model.capabilities.reasoning;
}

export function stripInlineThinkTags(raw: string): { content: string; inlineThinking: string } {
  const thinkBlocks: string[] = [];
  const cleaned = raw
    .replace(/<think>([\s\S]*?)<\/think>/gi, (_match, inner: string) => {
      const trimmed = inner.trim();
      if (trimmed) {
        thinkBlocks.push(trimmed);
      }
      return '';
    })
    .trim();
  return {
    content: cleaned,
    inlineThinking: thinkBlocks.join('\n\n'),
  };
}

export function hasLegacyLeakedHistory(messages: readonly ChatMessage[]): boolean {
  return messages.some(
    (msg) =>
      msg.role === 'assistant' &&
      (!msg.thinking || msg.thinking.trim().length === 0) &&
      /^(?:okay,\s+the\s+user|let\s+me\s+think|first,\s+i\s+should)/i.test(msg.content.trim()),
  );
}

export function resolveActiveProviderModel(preferred: string | null): ProviderModel | null {
  const models = useRegistryStore.getState().providerModels;
  if (models.length === 0) {
    return null;
  }
  if (preferred) {
    const found = models.find(
      (m) => `${m.providerId}::${m.id}` === preferred || m.id === preferred || m.name === preferred,
    );
    if (found) {
      return found;
    }
  }
  return models[0] ?? null;
}

export function resolveActiveModelName(preferred: string | null): string | null {
  return resolveActiveProviderModel(preferred)?.name ?? null;
}

export function explainChatError(err: unknown, modelLabel: string | null): string {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  if (lower.includes('tauri desktop runtime')) {
    return (
      "I can't reach model providers from a plain browser tab. " +
      'Launch the desktop app with `npm run tauri dev`.'
    );
  }

  if (lower.includes('401') || lower.includes('403') || lower.includes('api key')) {
    return (
      `Authentication failed for ${modelLabel ?? 'this provider'}. ` +
      'Open Models in the left rail to check or replace your API key in the OS keychain.'
    );
  }

  if (lower.includes('429') || lower.includes('rate limit')) {
    return `${modelLabel ?? 'The provider'} is rate limited right now (HTTP 429). Wait a moment and click Retry.`;
  }

  if (lower.includes('404') || lower.includes('endpoint not found')) {
    return `The endpoint for ${modelLabel ?? 'this provider'} returned HTTP 404. Check the provider base URL in Models.`;
  }

  if (lower.includes('timeout') || lower.includes('timed out')) {
    return `${modelLabel ?? 'The model'} timed out while loading or generating. Wait a moment and click Retry.`;
  }

  if (
    lower.includes('not running') ||
    lower.includes('cannot reach') ||
    lower.includes('econnrefused') ||
    lower.includes('connect')
  ) {
    return (
      `Could not reach ${modelLabel ?? 'the model provider'}. ` +
      'Check that your local server is running or you are online, then click Retry.'
    );
  }

  // Extract human-readable error message from JSON error bodies (Gemini, OpenAI, Anthropic)
  let cleanDetail = raw;
  const jsonStart = raw.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(raw.slice(jsonStart)) as {
        error?: { message?: unknown; code?: unknown; status?: unknown } | string;
        message?: unknown;
      };
      const prefix = raw.slice(0, jsonStart).trim().replace(/:$/, '');
      let extracted: string | null = null;
      if (typeof parsed.error === 'string' && parsed.error.trim()) {
        extracted = parsed.error.trim();
      } else if (
        parsed.error &&
        typeof parsed.error === 'object' &&
        typeof parsed.error.message === 'string' &&
        parsed.error.message.trim()
      ) {
        extracted = parsed.error.message.trim();
      } else if (typeof parsed.message === 'string' && parsed.message.trim()) {
        extracted = parsed.message.trim();
      }
      if (extracted) {
        cleanDetail = prefix ? `${prefix}: ${extracted}` : extracted;
      }
    } catch {
      // Keep raw error text if JSON parsing fails
    }
  }

  return `Request to ${modelLabel ?? 'the provider'} failed: ${cleanDetail}. You can click Retry to try again.`;
}

function toMessageRecord(threadId: string, msg: ChatMessage): ChatMessageRecord {
  return {
    id: msg.id,
    thread_id: threadId,
    role: msg.role,
    content: msg.content,
    thinking: msg.thinking ?? null,
    thinking_ms: msg.thinkingMs ?? null,
    status: msg.status === 'streaming' ? 'stopped' : msg.status,
    model: msg.model ?? null,
    steps_json: msg.steps ? JSON.stringify(msg.steps) : null,
    created_at: msg.createdAt,
  };
}

function fromMessageRecord(rec: ChatMessageRecord): ChatMessage {
  let steps: ToolStepRecord[] | undefined;
  if (rec.steps_json) {
    try {
      const parsed: unknown = JSON.parse(rec.steps_json);
      if (Array.isArray(parsed)) {
        steps = parsed as ToolStepRecord[];
      }
    } catch {
      steps = undefined;
    }
  }
  return {
    id: rec.id,
    role: rec.role === 'user' ? 'user' : 'assistant',
    content: rec.content,
    createdAt: rec.created_at,
    status:
      rec.status === 'error' || rec.status === 'stopped' || rec.status === 'complete'
        ? rec.status
        : 'complete',
    ...(rec.thinking !== null ? { thinking: rec.thinking } : {}),
    ...(rec.thinking_ms !== null ? { thinkingMs: rec.thinking_ms } : {}),
    ...(rec.model !== null ? { model: rec.model } : {}),
    ...(steps !== undefined ? { steps } : {}),
  };
}

async function syncThreadMessagesToDb(
  threadId: string | null,
  trimmedHistory: readonly ChatMessage[],
): Promise<void> {
  if (!threadId || !isTauriRuntime()) {
    return;
  }
  await chatClearThread(threadId);
  for (const msg of trimmedHistory) {
    await chatUpsertMessage(toMessageRecord(threadId, msg));
  }
}

async function hydrateMessageAttachments(messages: ChatMessage[]): Promise<ChatMessage[]> {
  if (!isTauriRuntime() || messages.length === 0) {
    return messages;
  }
  const hydrated = await Promise.all(
    messages.map(async (msg) => {
      if (msg.role !== 'user') {
        return msg;
      }
      const list = await attachmentListForMessage(msg.id).catch(() => []);
      return list.length > 0 ? { ...msg, attachments: list } : msg;
    }),
  );
  return hydrated;
}

export const useChatStore = create<ChatStoreState>()((set, get) => ({
  threads: [],
  activeThreadId: null,
  messages: loadSavedMessages(),
  stagedAttachments: [],
  attachmentError: null,
  activeModel: null,
  deepThinking: false,
  isSending: false,
  isStreaming: false,
  isSlowLoading: false,
  hasInitialized: false,
  activeRunId: 0,
  activeStreamRequestId: null,
  pendingApproval: null,
  pendingCloudConsent: null,
  pendingAttachmentCloudConsent: null,

  initializeChatStore: async () => {
    if (!isTauriRuntime()) {
      set({ hasInitialized: true });
      return;
    }
    if (get().hasInitialized) {
      return;
    }

    const runIdAtStart = get().activeRunId;
    const msgCountAtStart = get().messages.length;
    const threadIdAtStart = get().activeThreadId;

    try {
      let threads = await chatListThreads();
      const migratedFlag =
        typeof window !== 'undefined' && window.localStorage.getItem(MIGRATION_FLAG_KEY) === 'done';

      if (!migratedFlag) {
        const legacy = loadSavedMessages();
        if (legacy.length > 0 && threads.length === 0) {
          const migratedThread = await chatMigrateLegacy(
            legacy.map((msg) => ({
              id: msg.id,
              role: msg.role,
              content: msg.content,
              thinking: msg.thinking ?? null,
              thinking_ms: msg.thinkingMs ?? null,
              status: msg.status,
              model: msg.model ?? null,
              steps_json: msg.steps ? JSON.stringify(msg.steps) : null,
              created_at: msg.createdAt,
            })),
          );
          if (migratedThread) {
            threads = [migratedThread];
          }
        }
        if (typeof window !== 'undefined') {
          window.localStorage.setItem(MIGRATION_FLAG_KEY, 'done');
        }
      }

      if (threads.length === 0) {
        const first = await chatCreateThread(createId(), 'New Chat');
        threads = [first];
      }

      const firstThreadId = threads[0]?.id ?? null;
      const loadedMessages = firstThreadId
        ? await hydrateMessageAttachments(
            (await chatGetMessages(firstThreadId)).map(fromMessageRecord),
          )
        : [];
      const staged = await attachmentListStaged().catch(() => []);

      const currentState = get();
      const sendStartedDuringInit =
        currentState.activeRunId !== runIdAtStart ||
        currentState.isSending ||
        currentState.isStreaming ||
        currentState.pendingCloudConsent !== null ||
        currentState.pendingApproval !== null ||
        currentState.messages.length > msgCountAtStart ||
        currentState.activeThreadId !== threadIdAtStart;

      if (sendStartedDuringInit) {
        const existingIds = new Set(currentState.threads.map((t) => t.id));
        const mergedThreads = [
          ...currentState.threads,
          ...threads.filter((t) => !existingIds.has(t.id)),
        ];
        set({ threads: mergedThreads, hasInitialized: true });
        return;
      }

      // On initial launch landing on Home, do not attach an existing non-empty thread
      // so the next prompt sent from Home starts a fresh conversation.
      const isHomeWithHistory =
        useAppStore.getState().activeScreen === 'start' && loadedMessages.length > 0;
      if (isHomeWithHistory) {
        set({
          threads,
          activeThreadId: null,
          messages: [],
          stagedAttachments: staged,
          hasInitialized: true,
        });
        return;
      }

      set({
        threads,
        activeThreadId: firstThreadId,
        messages: loadedMessages,
        stagedAttachments: staged,
        hasInitialized: true,
      });
    } catch {
      // Fall back to in-memory/localStorage if SQLite isn't available
      set({ hasInitialized: true });
    }
  },

  selectThread: async (threadId) => {
    if (get().isStreaming || get().isSending || get().pendingCloudConsent !== null) {
      get().stopStreaming();
    }
    const loaded = await hydrateMessageAttachments(
      (await chatGetMessages(threadId)).map(fromMessageRecord),
    );
    set({ activeThreadId: threadId, messages: loaded });
  },

  createThread: async (title = 'New Chat') => {
    if (get().isStreaming || get().isSending || get().pendingCloudConsent !== null) {
      get().stopStreaming();
    }
    const id = createId();
    const created = await chatCreateThread(id, title);
    set((state) => ({
      threads: [created, ...state.threads],
      activeThreadId: created.id,
      messages: [],
    }));
    return created.id;
  },

  startNewChat: async () => {
    const {
      activeThreadId,
      messages,
      isStreaming,
      isSending,
      pendingCloudConsent,
      stopStreaming,
      createThread,
    } = get();
    if (isStreaming || isSending || pendingCloudConsent !== null) {
      stopStreaming();
    }
    if (activeThreadId && messages.length === 0) {
      return activeThreadId;
    }
    return createThread('New Chat');
  },

  renameThread: async (threadId, title) => {
    const trimmed = title.trim();
    if (!trimmed) {
      return;
    }
    await chatRenameThread(threadId, trimmed);
    set((state) => ({
      threads: state.threads.map((t) => (t.id === threadId ? { ...t, title: trimmed } : t)),
    }));
  },

  clearThread: async (threadId) => {
    await chatClearThread(threadId);
    if (get().activeThreadId === threadId) {
      if (get().isStreaming || get().isSending) {
        get().stopStreaming();
      }
      saveMessages([]);
      set({ messages: [] });
    }
  },

  deleteThread: async (threadId) => {
    await chatDeleteThread(threadId);
    const remaining = get().threads.filter((t) => t.id !== threadId);
    if (remaining.length === 0) {
      set({ threads: [], activeThreadId: null, messages: [] });
      return;
    }
    const nextActive =
      get().activeThreadId === threadId ? (remaining[0]?.id ?? null) : get().activeThreadId;
    const loaded = nextActive ? (await chatGetMessages(nextActive)).map(fromMessageRecord) : [];
    set({ threads: remaining, activeThreadId: nextActive, messages: loaded });
  },

  setActiveModel: (activeModel) => {
    set({ activeModel });
  },

  toggleDeepThinking: () => {
    set((state) => ({ deepThinking: !state.deepThinking }));
  },

  clearAttachmentError: () => {
    set({ attachmentError: null });
  },

  pickAndStageAttachments: async () => {
    set({ attachmentError: null });
    try {
      const added = await attachmentPickAndStage(get().activeThreadId ?? undefined);
      if (added.length > 0) {
        set((state) => ({ stagedAttachments: [...state.stagedAttachments, ...added] }));
      }
    } catch (err) {
      set({ attachmentError: err instanceof Error ? err.message : 'Failed to attach file.' });
    }
  },

  stageDroppedFiles: async (files) => {
    set({ attachmentError: null });
    for (const file of files) {
      try {
        const buffer = await file.arrayBuffer();
        const bytes = Array.from(new Uint8Array(buffer));
        const staged = await attachmentStageBytes(
          file.name,
          bytes,
          get().activeThreadId ?? undefined,
        );
        set((state) => ({ stagedAttachments: [...state.stagedAttachments, staged] }));
      } catch (err) {
        set({
          attachmentError: err instanceof Error ? err.message : `Failed to attach "${file.name}".`,
        });
        break;
      }
    }
  },

  removeStagedAttachment: async (id) => {
    try {
      await attachmentRemoveStaged(id);
    } catch {
      // Remove from UI state even if already cleaned up
    }
    set((state) => ({
      stagedAttachments: state.stagedAttachments.filter((a) => a.id !== id),
      attachmentError: null,
    }));
  },

  respondToAttachmentCloudConsent: (agreed) => {
    const pending = get().pendingAttachmentCloudConsent;
    if (pending) {
      set({ pendingAttachmentCloudConsent: null });
      pending.resolve(agreed);
    }
  },

  respondToApproval: (approved) => {
    const pending = get().pendingApproval;
    if (pending) {
      const model = resolveActiveProviderModel(get().activeModel);
      void auditRecordUiDecision({
        eventType: approved ? 'approval.approved' : 'approval.denied',
        threadId: get().activeThreadId,
        toolOrProvider: pending.toolName,
        model: model?.name ?? null,
        isLocal: model?.isLocal ?? null,
        targetPath: typeof pending.args.path === 'string' ? pending.args.path : null,
        destinationHost: typeof pending.args.url === 'string' ? pending.args.url : null,
      });
      set({ pendingApproval: null });
      pending.resolve(approved);
    }
  },

  respondToCloudConsent: (agreed) => {
    const pending = get().pendingCloudConsent;
    if (pending) {
      if (agreed) {
        useAppStore.getState().grantCloudConsent(pending.providerId);
        void auditRecordUiDecision({
          eventType: 'consent.cloud_granted',
          threadId: get().activeThreadId,
          toolOrProvider: pending.providerName,
          model: pending.modelName,
          isLocal: false,
        });
      }
      set({ pendingCloudConsent: null });
      pending.resolve(agreed);
    }
  },

  stopStreaming: () => {
    const pending = get().pendingApproval;
    if (pending) {
      pending.resolve(false);
    }
    const consent = get().pendingCloudConsent;
    if (consent) {
      consent.resolve(false);
    }
    const attConsent = get().pendingAttachmentCloudConsent;
    if (attConsent) {
      attConsent.resolve(false);
    }

    const streamRequestId = get().activeStreamRequestId;
    if (streamRequestId) {
      void cancelOllamaChat(streamRequestId);
    }

    set((state) => {
      const updated = state.messages.map((msg) =>
        msg.status === 'streaming' ? { ...msg, status: 'stopped' as const } : msg,
      );
      saveMessages(updated);
      const threadId = state.activeThreadId;
      if (threadId) {
        for (let i = 0; i < state.messages.length; i += 1) {
          const prevMsg = state.messages[i];
          const nextMsg = updated[i];
          if (prevMsg?.status === 'streaming' && nextMsg) {
            void chatUpsertMessage(toMessageRecord(threadId, nextMsg));
          }
        }
      }
      return {
        messages: updated,
        isSending: false,
        isStreaming: false,
        isSlowLoading: false,
        activeStreamRequestId: null,
        pendingApproval: null,
        pendingCloudConsent: null,
        pendingAttachmentCloudConsent: null,
        activeRunId: state.activeRunId + 1,
      };
    });

    void browserStop();
    const orb = useOrbStore.getState();
    orb.setAudioBands({ low: 0, mid: 0, high: 0 });
    orb.setEnergy(0.45);
    orb.setState('idle');
  },

  clearHistory: () => {
    const pending = get().pendingApproval;
    if (pending) {
      pending.resolve(false);
    }
    const consent = get().pendingCloudConsent;
    if (consent) {
      consent.resolve(false);
    }
    const attConsent = get().pendingAttachmentCloudConsent;
    if (attConsent) {
      attConsent.resolve(false);
    }
    saveMessages([]);
    const threadId = get().activeThreadId;
    if (threadId) {
      void chatClearThread(threadId);
    }
    set((state) => ({
      messages: [],
      isSending: false,
      isStreaming: false,
      isSlowLoading: false,
      activeStreamRequestId: null,
      pendingApproval: null,
      pendingCloudConsent: null,
      activeRunId: state.activeRunId + 1,
    }));
  },

  clearAllHistory: async () => {
    const pending = get().pendingApproval;
    if (pending) {
      pending.resolve(false);
    }
    const consent = get().pendingCloudConsent;
    if (consent) {
      consent.resolve(false);
    }
    const attConsent = get().pendingAttachmentCloudConsent;
    if (attConsent) {
      attConsent.resolve(false);
    }
    const currentThreads = [...get().threads];
    saveMessages([]);
    if (isTauriRuntime() && currentThreads.length > 0) {
      await Promise.all(currentThreads.map((t) => chatDeleteThread(t.id)));
    }
    set((state) => ({
      threads: [],
      activeThreadId: null,
      messages: [],
      isSending: false,
      isStreaming: false,
      isSlowLoading: false,
      activeStreamRequestId: null,
      pendingApproval: null,
      pendingCloudConsent: null,
      activeRunId: state.activeRunId + 1,
    }));
  },

  sendMessage: async (rawText) => {
    const text = rawText.trim();
    if (!text || get().isStreaming || get().isSending) {
      return;
    }

    set({ isSending: true });

    let thinkingTimerId: ReturnType<typeof setInterval> | null = null;
    let slowTimerId: ReturnType<typeof setTimeout> | null = null;
    let threadId = get().activeThreadId;
    let activeModelLabel: string | null = null;
    let runId = get().activeRunId;
    let assistantId = '';

    try {
      const activeAgent = useAgentStore.getState().getActiveAgent();
      const model = resolveActiveProviderModel(activeAgent.model ?? get().activeModel);
      const userMessage: ChatMessage = {
        id: createId(),
        role: 'user',
        content: text,
        createdAt: Date.now(),
        status: 'complete',
      };

      if (!model) {
        if (!threadId && isTauriRuntime()) {
          const created = await chatCreateThread(createId(), text.slice(0, 36));
          threadId = created.id;
          set((state) => ({
            threads: [created, ...state.threads],
            activeThreadId: created.id,
          }));
        }
        const errorMessage: ChatMessage = {
          id: createId(),
          role: 'assistant',
          content:
            'No model is connected or enabled. Open Models in the sidebar to connect a local server (Ollama, LM Studio, llama.cpp) or add a cloud API key.',
          createdAt: Date.now(),
          status: 'error',
        };
        set((state) => {
          const next = [...state.messages, userMessage, errorMessage];
          saveMessages(next);
          return { messages: next };
        });
        if (threadId) {
          void chatUpsertMessage(toMessageRecord(threadId, userMessage));
          void chatUpsertMessage(toMessageRecord(threadId, errorMessage));
        }
        useOrbStore.getState().triggerError();
        return;
      }

      activeModelLabel = model.name;
      const stagedForSend = [...get().stagedAttachments];
      const hasImageAttachment = stagedForSend.some((a) => a.kind === 'image');

      if (hasImageAttachment && !model.capabilities.vision) {
        set({
          attachmentError:
            'Selected model does not support images. Switch to a vision model or remove the image.',
        });
        return;
      }

      if (!model.isLocal && !useAppStore.getState().cloudConsentByProvider[model.providerId]) {
        const agreed = await new Promise<boolean>((resolve) => {
          set({
            pendingCloudConsent: {
              providerId: model.providerId,
              providerName: model.providerName,
              modelName: model.name,
              resolve,
            },
          });
        });

        if (!agreed) {
          return;
        }
      }

      // Decision 3: Always warn before sending attached files to a cloud model (no "Remember").
      if (stagedForSend.length > 0 && !model.isLocal) {
        const allowed = await new Promise<boolean>((resolve) => {
          set({
            pendingAttachmentCloudConsent: {
              providerId: model.providerId,
              providerName: model.providerName,
              modelName: model.name,
              files: stagedForSend,
              resolve,
            },
          });
        });

        if (!allowed) {
          return;
        }
      }

      const attachedIds = stagedForSend.map((a) => a.id);
      if (stagedForSend.length > 0) {
        userMessage.attachments = stagedForSend;
        set({ stagedAttachments: [], attachmentError: null });
      }

      assistantId = createId();
      const assistantPlaceholder: ChatMessage = {
        id: assistantId,
        role: 'assistant',
        content: '',
        thinking: '',
        createdAt: Date.now(),
        status: 'streaming',
        model: model.name,
        steps: [],
      };

      runId = get().activeRunId + 1;
      const manifests = useRegistryStore.getState().manifests;
      const toolsManifestEnabled = isManifestEnabled(manifests, 'tool.ollama-tools', true);
      const folderToolsEnabled = isManifestEnabled(manifests, 'tool.workspace-files', true);
      const webSearchManifestEnabled = isManifestEnabled(manifests, 'tool.web-search', true);
      const chromeManifestEnabled = isManifestEnabled(manifests, 'tool.chrome-browser', true);
      const browserAgentEnabled = isManifestEnabled(manifests, 'tool.browser-agent', true);
      const memoryEnabled = isManifestEnabled(manifests, 'memory.sqlite', true);
      const maxSteps = useAppStore.getState().browserMaxSteps || MAX_TOOL_STEPS;
      const customTools = useCustomToolsStore.getState().customTools;
      const customToolDefs = customTools
        .filter((tool) => isManifestEnabled(manifests, tool.id, tool.enabled))
        .map(toCustomToolDefinition);
      const agentAllowedTools = [
        ...STUDIO_TOOLS.filter((t) => activeAgent.allowedTools.includes(t.function.name)),
        ...customToolDefs,
      ];
      const toolsEnabled =
        model.capabilities.tools && toolsManifestEnabled && agentAllowedTools.length > 0;

      if (!threadId && isTauriRuntime()) {
        const created = await chatCreateThread(createId(), text.slice(0, 36));
        threadId = created.id;
        set((state) => ({ threads: [created, ...state.threads], activeThreadId: created.id }));
      }

      const priorHistory: OllamaChatMessage[] = get()
        .messages.filter((m) => m.status !== 'error' && m.content.trim().length > 0)
        .slice(-6)
        .map((m) => ({ role: m.role, content: m.content }));

      set((state) => {
        const next = [...state.messages, userMessage, assistantPlaceholder];
        saveMessages(next);
        return {
          messages: next,
          activeModel: `${model.providerId}::${model.id}`,
          isStreaming: true,
          isSlowLoading: false,
          activeRunId: runId,
        };
      });
      if (threadId) {
        void chatUpsertMessage(toMessageRecord(threadId, userMessage)).then(() => {
          if (attachedIds.length > 0) {
            void attachmentCommitToMessage(userMessage.id, attachedIds);
          }
        });
      }

      const [allowedFolder, hasSearchKey, chromeAvailable, browserAvailable, relevantMemories] =
        await Promise.all([
          folderToolsEnabled ? getAllowedFolder().catch(() => null) : Promise.resolve(null),
          webSearchManifestEnabled ? hasSearchApiKey().catch(() => false) : Promise.resolve(false),
          chromeManifestEnabled
            ? checkChromeAvailable().catch(() => false)
            : Promise.resolve(false),
          browserAgentEnabled ? browserCheckAvailable().catch(() => false) : Promise.resolve(false),
          memoryEnabled ? searchMemories(text, 5).catch(() => []) : Promise.resolve([]),
        ]);

      if (get().activeRunId !== runId) {
        return;
      }

      const effectiveAllowedTools = agentAllowedTools.filter((t) => {
        if (!isToolAllowedByManifests(t.function.name, manifests)) {
          return false;
        }
        if (t.function.name === 'web_search' && !hasSearchKey) {
          return false;
        }
        if (t.function.name === 'open_in_chrome' && !chromeAvailable) {
          return false;
        }
        if (isBrowserTool(t.function.name) && !browserAvailable) {
          return false;
        }
        return true;
      });
      const effectiveToolsEnabled =
        model.capabilities.tools && toolsManifestEnabled && effectiveAllowedTools.length > 0;

      const systemPrompt = buildSystemPrompt({
        activeModel: model.name,
        agentName: activeAgent.name,
        agentInstructions: activeAgent.instructions,
        allowedFolder,
        hasSearchKey: webSearchManifestEnabled && hasSearchKey,
        toolsEnabled: effectiveToolsEnabled,
        folderToolsEnabled,
        webSearchEnabled: webSearchManifestEnabled,
        chromeEnabled: chromeManifestEnabled,
        chromeAvailable,
        browserAgentEnabled: browserAgentEnabled && browserAvailable,
        memoryEnabled,
        agentAllowedTools: activeAgent.allowedTools,
        memories: relevantMemories,
      });

      const historyForApi: OllamaChatMessage[] = [
        { role: 'system', content: systemPrompt },
        ...priorHistory,
        { role: 'user', content: text },
      ];

      const orb = useOrbStore.getState();
      orb.setState('thinking');
      orb.setEnergy(0.7);

      const updateStep = (step: ToolStepRecord): void => {
        set((state) => ({
          messages: state.messages.map((msg) => {
            if (msg.id !== assistantId) {
              return msg;
            }
            const existing = msg.steps ?? [];
            const hasStep = existing.some((s) => s.id === step.id);
            return {
              ...msg,
              steps: hasStep
                ? existing.map((s) => (s.id === step.id ? step : s))
                : [...existing, step],
            };
          }),
        }));
      };

      let stepCounter = 0;
      let thinkingStartedAt: number | null = null;
      let contentStarted = false;
      const thinkEnabled = isQwen3Model(model.id) ? true : get().deepThinking;

      slowTimerId = setTimeout(() => {
        if (get().activeRunId === runId && !contentStarted) {
          set({ isSlowLoading: true });
        }
      }, 10_000);

      thinkingTimerId = setInterval(() => {
        if (get().activeRunId !== runId || contentStarted) {
          return;
        }
        if (thinkingStartedAt !== null) {
          const elapsed = Date.now() - thinkingStartedAt;
          set((state) => ({
            messages: state.messages.map((msg) =>
              msg.id === assistantId ? { ...msg, thinkingMs: elapsed } : msg,
            ),
          }));
        }
      }, 100);

      let lastBrowserUrl: string | undefined;
      let lastBrowserSnapshotId: string | undefined;

      for (let turn = 0; turn < maxSteps; turn += 1) {
        if (get().activeRunId !== runId) {
          return;
        }

        const streamRequestId = createId();
        set({ activeStreamRequestId: streamRequestId });

        const result = await chatWithProvider(
          {
            kind: model.kind,
            baseUrl: model.baseUrl,
            providerId: model.providerId,
            model: model.id,
            messages: historyForApi,
            stream: true,
            think: thinkEnabled,
            keepAlive: '15m',
            threadId,
            ...(turn === 0 && attachedIds.length > 0
              ? { attachmentIds: attachedIds, supportsVision: model.capabilities.vision }
              : {}),
            ...(effectiveToolsEnabled ? { tools: [...effectiveAllowedTools] } : {}),
          },
          (chunk) => {
            if (get().activeRunId !== runId) {
              return;
            }

            if (chunk.thinking_delta.length > 0) {
              set({ isSlowLoading: false });
              if (thinkingStartedAt === null) {
                thinkingStartedAt = Date.now();
              }
              const currentOrb = useOrbStore.getState();
              if (currentOrb.state !== 'thinking') {
                currentOrb.setState('thinking');
              }
            } else if (chunk.delta.length > 0) {
              contentStarted = true;
              set({ isSlowLoading: false });
              const currentOrb = useOrbStore.getState();
              if (currentOrb.state !== 'speaking') {
                currentOrb.setState('speaking');
              }
              const intensity = Math.min(1, 0.25 + chunk.delta.length * 0.08);
              currentOrb.setAudioBands({
                low: intensity * 0.7,
                mid: intensity,
                high: Math.min(1, intensity * 0.85),
              });
            }

            if (chunk.delta.length > 0 || chunk.thinking_delta.length > 0) {
              const elapsedMs =
                thinkingStartedAt !== null ? Date.now() - thinkingStartedAt : undefined;
              set((state) => ({
                messages: state.messages.map((msg) => {
                  if (msg.id !== assistantId) {
                    return msg;
                  }
                  return {
                    ...msg,
                    content: msg.content + chunk.delta,
                    thinking: (msg.thinking ?? '') + chunk.thinking_delta,
                    ...(elapsedMs !== undefined && !contentStarted
                      ? { thinkingMs: elapsedMs }
                      : {}),
                  };
                }),
              }));
            }
          },
          streamRequestId,
        );

        if (get().activeRunId !== runId) {
          return;
        }

        if (!result.tool_calls.length || !toolsEnabled) {
          const rawContent = result.content || '';
          const stripped = stripInlineThinkTags(rawContent);
          set((state) => {
            const next = state.messages.map((msg) => {
              if (msg.id !== assistantId) {
                return msg;
              }
              const fallbackStripped = stripInlineThinkTags(msg.content);
              const finalContent = stripped.content || fallbackStripped.content;
              const combinedThinking = [
                result.thinking || msg.thinking || '',
                stripped.inlineThinking || fallbackStripped.inlineThinking,
              ]
                .filter((part) => part.length > 0)
                .join('\n\n');
              return {
                ...msg,
                content: finalContent,
                thinking: combinedThinking,
                status: 'complete' as const,
              };
            });
            saveMessages(next);
            const savedMsg = next.find((m) => m.id === assistantId);
            if (threadId && savedMsg) {
              void chatUpsertMessage(toMessageRecord(threadId, savedMsg));
            }
            return {
              messages: next,
              isStreaming: false,
              isSlowLoading: false,
            };
          });

          const finalOrb = useOrbStore.getState();
          finalOrb.setAudioBands({ low: 0, mid: 0, high: 0 });
          finalOrb.setEnergy(0.45);
          finalOrb.setState('idle');
          return;
        }

        historyForApi.push({
          role: 'assistant',
          content: result.content,
          ...(result.thinking ? { thinking: result.thinking } : {}),
          tool_calls: result.tool_calls,
        });

        for (const call of result.tool_calls) {
          if (get().activeRunId !== runId) {
            return;
          }

          stepCounter += 1;
          const stepId = createId();
          const toolName = call.function.name;
          const args = call.function.arguments;
          const description = describeToolAction(toolName, args);

          const currentOrb = useOrbStore.getState();
          currentOrb.setState('acting');
          currentOrb.setProgress({
            step: Math.min(stepCounter, MAX_TOOL_STEPS),
            total: MAX_TOOL_STEPS,
            label: description,
          });

          let approved = true;
          const currentManifests = useRegistryStore.getState().manifests;
          if (!activeAgent.allowedTools.includes(toolName)) {
            const blockedMsg = `Tool "${toolName}" is not allowed for agent "${activeAgent.name}".`;
            updateStep({
              id: stepId,
              name: toolName,
              description,
              status: 'denied',
              output: blockedMsg,
            });
            historyForApi.push({
              role: 'tool',
              tool_name: toolName,
              ...(call.id ? { tool_call_id: call.id } : {}),
              content: blockedMsg,
            });
            continue;
          }
          if (!isToolAllowedByManifests(toolName, currentManifests)) {
            const blockedMsg = `Tool "${toolName}" is disabled in Tools.`;
            updateStep({
              id: stepId,
              name: toolName,
              description,
              status: 'denied',
              output: blockedMsg,
            });
            historyForApi.push({
              role: 'tool',
              tool_name: toolName,
              ...(call.id ? { tool_call_id: call.id } : {}),
              content: blockedMsg,
            });
            continue;
          }

          if (toolRequiresApproval(toolName)) {
            updateStep({
              id: stepId,
              name: toolName,
              description,
              status: 'pending_approval',
            });

            approved = await new Promise<boolean>((resolve) => {
              set({
                pendingApproval: {
                  stepId,
                  messageId: assistantId,
                  toolName,
                  description,
                  args,
                  resolve,
                },
              });
            });

            if (get().activeRunId !== runId) {
              return;
            }
          }

          if (!approved) {
            const deniedMsg = `User denied permission for "${description}".`;
            updateStep({
              id: stepId,
              name: toolName,
              description,
              status: 'denied',
              output: deniedMsg,
            });
            historyForApi.push({
              role: 'tool',
              tool_name: toolName,
              ...(call.id ? { tool_call_id: call.id } : {}),
              content: deniedMsg,
            });
            continue;
          }

          updateStep({
            id: stepId,
            name: toolName,
            description,
            status: 'running',
          });

          try {
            let fileApprovalToken: string | undefined;
            if (toolName === 'write_file') {
              const targetPath = typeof args.path === 'string' ? args.path : '';
              const targetContent = typeof args.content === 'string' ? args.content : '';
              fileApprovalToken = await issueFileApprovalToken('write', targetPath, targetContent);
            } else if (toolName === 'delete_file') {
              const targetPath = typeof args.path === 'string' ? args.path : '';
              fileApprovalToken = await issueFileApprovalToken('delete', targetPath);
            }
            const output = await executeStudioTool(toolName, args, {
              activeModel: model.name,
              threadId,
              ...(fileApprovalToken ? { fileApprovalToken } : {}),
              ...(lastBrowserUrl ? { expectedUrl: lastBrowserUrl } : {}),
              ...(lastBrowserSnapshotId ? { expectedSnapshotId: lastBrowserSnapshotId } : {}),
              onBrowserSnapshot: (page) => {
                lastBrowserUrl = page.url;
                lastBrowserSnapshotId = page.snapshotId;
              },
            });
            updateStep({
              id: stepId,
              name: toolName,
              description,
              status: 'done',
              output,
            });
            historyForApi.push({
              role: 'tool',
              tool_name: toolName,
              ...(call.id ? { tool_call_id: call.id } : {}),
              content: output,
            });
          } catch (toolErr) {
            const errStr = toolErr instanceof Error ? toolErr.message : String(toolErr);
            if (errStr.includes('STALE_TARGET:') && isBrowserTool(toolName)) {
              const reapproveDesc = `${description} (Page changed — please re-approve)`;
              updateStep({
                id: stepId,
                name: toolName,
                description: reapproveDesc,
                status: 'pending_approval',
                output: errStr,
              });
              const reapproved = await new Promise<boolean>((resolve) => {
                set({
                  pendingApproval: {
                    stepId,
                    messageId: assistantId,
                    toolName,
                    description: reapproveDesc,
                    args,
                    resolve,
                  },
                });
              });
              if (get().activeRunId !== runId) {
                return;
              }
              if (reapproved) {
                try {
                  const retryOutput = await executeStudioTool(toolName, args, {
                    activeModel: model.name,
                    threadId,
                    onBrowserSnapshot: (page) => {
                      lastBrowserUrl = page.url;
                      lastBrowserSnapshotId = page.snapshotId;
                    },
                  });
                  updateStep({
                    id: stepId,
                    name: toolName,
                    description,
                    status: 'done',
                    output: retryOutput,
                  });
                  historyForApi.push({
                    role: 'tool',
                    tool_name: toolName,
                    ...(call.id ? { tool_call_id: call.id } : {}),
                    content: retryOutput,
                  });
                  continue;
                } catch (retryErr) {
                  const retryStr = retryErr instanceof Error ? retryErr.message : String(retryErr);
                  updateStep({
                    id: stepId,
                    name: toolName,
                    description,
                    status: 'error',
                    output: retryStr,
                  });
                  historyForApi.push({
                    role: 'tool',
                    tool_name: toolName,
                    ...(call.id ? { tool_call_id: call.id } : {}),
                    content: `Tool error: ${retryStr}`,
                  });
                  continue;
                }
              }
              const deniedMsg = `User denied re-approval after page changed for "${description}".`;
              updateStep({
                id: stepId,
                name: toolName,
                description: reapproveDesc,
                status: 'denied',
                output: deniedMsg,
              });
              historyForApi.push({
                role: 'tool',
                tool_name: toolName,
                ...(call.id ? { tool_call_id: call.id } : {}),
                content: deniedMsg,
              });
              continue;
            }
            updateStep({
              id: stepId,
              name: toolName,
              description,
              status: 'error',
              output: errStr,
            });
            historyForApi.push({
              role: 'tool',
              tool_name: toolName,
              ...(call.id ? { tool_call_id: call.id } : {}),
              content: `Tool error: ${errStr}`,
            });
          }
        }

        const nextTurnOrb = useOrbStore.getState();
        nextTurnOrb.setState('thinking');
      }

      set((state) => {
        const next = state.messages.map((msg) =>
          msg.id === assistantId
            ? {
                ...msg,
                content:
                  msg.content || `Reached the maximum tool step limit (${String(maxSteps)} steps).`,
                status: 'complete' as const,
              }
            : msg,
        );
        saveMessages(next);
        const savedMsg = next.find((m) => m.id === assistantId);
        if (threadId && savedMsg) {
          void chatUpsertMessage(toMessageRecord(threadId, savedMsg));
        }
        return { messages: next, isStreaming: false, isSlowLoading: false };
      });
      useOrbStore.getState().setState('idle');
    } catch (err) {
      if (get().activeRunId !== runId && assistantId === '') {
        const explanation = explainChatError(err, activeModelLabel);
        const fallbackError: ChatMessage = {
          id: createId(),
          role: 'assistant',
          content: explanation,
          createdAt: Date.now(),
          status: 'error',
        };
        set((state) => {
          const next = [...state.messages, fallbackError];
          saveMessages(next);
          return { messages: next, pendingCloudConsent: null };
        });
        if (threadId) {
          void chatUpsertMessage(toMessageRecord(threadId, fallbackError));
        }
        return;
      }

      if (get().activeRunId !== runId) {
        return;
      }

      const explanation = explainChatError(err, activeModelLabel);
      set((state) => {
        const next = state.messages.map((msg) =>
          msg.id === assistantId
            ? {
                ...msg,
                content: explanation,
                status: 'error' as const,
              }
            : msg,
        );
        saveMessages(next);
        const savedError = next.find((m) => m.id === assistantId);
        if (threadId && savedError) {
          void chatUpsertMessage(toMessageRecord(threadId, savedError));
        }
        return {
          messages: next,
          isStreaming: false,
          isSlowLoading: false,
          pendingApproval: null,
        };
      });

      const errOrb = useOrbStore.getState();
      errOrb.setAudioBands({ low: 0, mid: 0, high: 0 });
      errOrb.triggerError();
    } finally {
      if (thinkingTimerId !== null) {
        clearInterval(thinkingTimerId);
      }
      if (slowTimerId !== null) {
        clearTimeout(slowTimerId);
      }
      set((state) => ({
        isSending: false,
        ...(state.activeRunId === runId
          ? { activeStreamRequestId: null, isSlowLoading: false }
          : {}),
      }));
    }
  },

  retryLast: async (targetAssistantId) => {
    if (get().isStreaming || get().isSending) {
      return;
    }

    const messages = get().messages;
    let actualIndex = -1;

    if (targetAssistantId) {
      const targetIdx = messages.findIndex((m) => m.id === targetAssistantId);
      if (targetIdx === -1) {
        return;
      }
      for (let i = targetIdx - 1; i >= 0; i -= 1) {
        if (messages[i]?.role === 'user') {
          actualIndex = i;
          break;
        }
      }
    } else {
      const lastUserIndex = [...messages].reverse().findIndex((m) => m.role === 'user');
      if (lastUserIndex !== -1) {
        actualIndex = messages.length - 1 - lastUserIndex;
      }
    }

    if (actualIndex === -1) {
      return;
    }

    const targetUserMessage = messages[actualIndex];
    if (!targetUserMessage) {
      return;
    }

    const trimmedHistory = messages.slice(0, actualIndex);
    saveMessages(trimmedHistory);
    set({ messages: trimmedHistory });

    await syncThreadMessagesToDb(get().activeThreadId, trimmedHistory);
    await get().sendMessage(targetUserMessage.content);
  },

  editAndResendMessage: async (messageId, newContent) => {
    const trimmed = newContent.trim();
    if (!trimmed || get().isStreaming || get().isSending) {
      return;
    }

    const messages = get().messages;
    const targetIndex = messages.findIndex((m) => m.id === messageId);
    if (targetIndex === -1) {
      return;
    }

    const trimmedHistory = messages.slice(0, targetIndex);
    saveMessages(trimmedHistory);
    set({ messages: trimmedHistory });

    await syncThreadMessagesToDb(get().activeThreadId, trimmedHistory);
    await get().sendMessage(trimmed);
  },
}));

import { create } from 'zustand';
import {
  cancelOllamaChat,
  chatWithOllama,
  getAllowedFolder,
  hasSearchApiKey,
  searchMemories,
  type OllamaChatMessage,
  type OllamaToolCall,
} from '../adapters';
import { useOrbStore } from '../orb';
import { useRegistryStore } from '../registry';
import { buildSystemPrompt } from './systemPrompt';
import {
  describeToolAction,
  executeStudioTool,
  STUDIO_TOOLS,
  toolRequiresApproval,
} from './toolRunner';

const STORAGE_KEY = 'studio-ai.chat-history.v1';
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
  resolve: (approved: boolean) => void;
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
}

export interface ChatStoreState {
  messages: readonly ChatMessage[];
  activeModel: string | null;
  deepThinking: boolean;
  isStreaming: boolean;
  activeRunId: number;
  activeStreamRequestId: string | null;
  pendingApproval: PendingToolApproval | null;
  setActiveModel: (model: string | null) => void;
  toggleDeepThinking: () => void;
  sendMessage: (rawText: string) => Promise<void>;
  stopStreaming: () => void;
  retryLast: () => Promise<void>;
  clearHistory: () => void;
  respondToApproval: (approved: boolean) => void;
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
    const serializable = messages.map((msg) => ({
      ...msg,
      status: msg.status === 'streaming' ? 'stopped' : msg.status,
    }));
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

export function supportsThinkToggle(model: string | null): boolean {
  if (!model) {
    return false;
  }
  // qwen3 must always send think: true so reasoning stays in the separate `thinking` field.
  return !isQwen3Model(model);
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

export function resolveActiveModelName(preferredModel: string | null): string | null {
  const manifests = useRegistryStore.getState().manifests;
  const enabledModels = manifests.filter((m) => m.type === 'models' && m.enabled);

  if (preferredModel) {
    const found = enabledModels.find(
      (m) => m.name === preferredModel || m.id === `ollama.${preferredModel}`,
    );
    if (found) {
      return found.name;
    }
  }

  return enabledModels[0]?.name ?? null;
}

export function explainChatError(err: unknown, model: string | null): string {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  if (lower.includes('tauri desktop runtime')) {
    return (
      "I can't reach your local Ollama server from a plain browser tab. " +
      'Launch the desktop app with `npm run tauri dev` so the Rust backend can connect to http://localhost:11434.'
    );
  }

  if (
    lower.includes('not running') ||
    lower.includes('econnrefused') ||
    lower.includes('connect')
  ) {
    return (
      "I couldn't connect to Ollama at http://localhost:11434. " +
      'Make sure Ollama is running on your machine, then click Retry.'
    );
  }

  if (lower.includes('not found') || lower.includes('pull')) {
    const target = model ?? 'qwen3:4b';
    return (
      `The model "${target}" isn't installed locally yet. ` +
      `Run \`ollama pull ${target}\` in your terminal or pick another model from the Models dock.`
    );
  }

  return `Something went wrong while talking to ${model ?? 'Ollama'}: ${raw}. You can click Retry to try again.`;
}

export const useChatStore = create<ChatStoreState>()((set, get) => ({
  messages: loadSavedMessages(),
  activeModel: null,
  deepThinking: false,
  isStreaming: false,
  activeRunId: 0,
  activeStreamRequestId: null,
  pendingApproval: null,

  setActiveModel: (activeModel) => {
    set({ activeModel });
  },

  toggleDeepThinking: () => {
    set((state) => ({ deepThinking: !state.deepThinking }));
  },

  respondToApproval: (approved) => {
    const pending = get().pendingApproval;
    if (pending) {
      set({ pendingApproval: null });
      pending.resolve(approved);
    }
  },

  stopStreaming: () => {
    const pending = get().pendingApproval;
    if (pending) {
      pending.resolve(false);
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
      return {
        messages: updated,
        isStreaming: false,
        activeStreamRequestId: null,
        pendingApproval: null,
        activeRunId: state.activeRunId + 1,
      };
    });

    const orb = useOrbStore.getState();
    orb.setAudioBands({ low: 0, mid: 0, high: 0 });
    orb.setEnergy(0.45);
    orb.setState('idle');
  },

  clearHistory: () => {
    saveMessages([]);
    set({ messages: [], isStreaming: false, pendingApproval: null });
  },

  sendMessage: async (rawText) => {
    const text = rawText.trim();
    if (!text || get().isStreaming) {
      return;
    }

    const model = resolveActiveModelName(get().activeModel);
    const userMessage: ChatMessage = {
      id: createId(),
      role: 'user',
      content: text,
      createdAt: Date.now(),
      status: 'complete',
    };

    if (!model) {
      const errorMessage: ChatMessage = {
        id: createId(),
        role: 'assistant',
        content:
          'No local Ollama model is enabled or installed. Open the Models dock below to refresh Ollama, or run `ollama pull qwen3:4b`.',
        createdAt: Date.now(),
        status: 'error',
      };
      set((state) => {
        const next = [...state.messages, userMessage, errorMessage];
        saveMessages(next);
        return { messages: next };
      });
      useOrbStore.getState().triggerError();
      return;
    }

    const assistantId = createId();
    const assistantPlaceholder: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      thinking: '',
      createdAt: Date.now(),
      status: 'streaming',
      model,
      steps: [],
    };

    const runId = get().activeRunId + 1;
    const toolsEnabled = useRegistryStore
      .getState()
      .manifests.some((m) => m.id === 'tool.ollama-tools' && m.enabled);

    const [allowedFolder, hasSearchKey, relevantMemories] = await Promise.all([
      getAllowedFolder().catch(() => null),
      hasSearchApiKey().catch(() => false),
      searchMemories(text, 5).catch(() => []),
    ]);

    const systemPrompt = buildSystemPrompt({
      activeModel: model,
      allowedFolder,
      hasSearchKey,
      toolsEnabled,
      memories: relevantMemories,
    });

    const historyForApi: OllamaChatMessage[] = [
      { role: 'system', content: systemPrompt },
      ...get()
        .messages.filter((m) => m.status !== 'error' && m.content.trim().length > 0)
        .slice(-6)
        .map((m) => ({ role: m.role, content: m.content })),
      { role: 'user', content: text },
    ];

    set((state) => {
      const next = [...state.messages, userMessage, assistantPlaceholder];
      saveMessages(next);
      return {
        messages: next,
        activeModel: model,
        isStreaming: true,
        activeRunId: runId,
      };
    });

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

    let thinkingTimerId: ReturnType<typeof setInterval> | null = null;

    try {
      let stepCounter = 0;
      let thinkingStartedAt: number | null = null;
      let contentStarted = false;
      const thinkEnabled = isQwen3Model(model) ? true : get().deepThinking;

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

      for (let turn = 0; turn < MAX_TOOL_STEPS; turn += 1) {
        if (get().activeRunId !== runId) {
          return;
        }

        const streamRequestId = createId();
        set({ activeStreamRequestId: streamRequestId });

        const result = await chatWithOllama(
          {
            model,
            messages: historyForApi,
            stream: true,
            think: thinkEnabled,
            keep_alive: '15m',
            ...(toolsEnabled ? { tools: [...STUDIO_TOOLS] } : {}),
          },
          (chunk) => {
            if (get().activeRunId !== runId) {
              return;
            }

            if (chunk.thinking_delta.length > 0) {
              if (thinkingStartedAt === null) {
                thinkingStartedAt = Date.now();
              }
              const currentOrb = useOrbStore.getState();
              if (currentOrb.state !== 'thinking') {
                currentOrb.setState('thinking');
              }
            } else if (chunk.delta.length > 0) {
              contentStarted = true;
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
          undefined,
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
            return {
              messages: next,
              isStreaming: false,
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
            const output = await executeStudioTool(toolName, args, { activeModel: model });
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
              content: output,
            });
          } catch (toolErr) {
            const errStr = toolErr instanceof Error ? toolErr.message : String(toolErr);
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
                  msg.content ||
                  `Reached the maximum tool step limit (${String(MAX_TOOL_STEPS)} steps).`,
                status: 'complete' as const,
              }
            : msg,
        );
        saveMessages(next);
        return { messages: next, isStreaming: false };
      });
      useOrbStore.getState().setState('idle');
    } catch (err) {
      if (get().activeRunId !== runId) {
        return;
      }

      const explanation = explainChatError(err, model);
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
        return {
          messages: next,
          isStreaming: false,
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
      if (get().activeRunId === runId) {
        set({ activeStreamRequestId: null });
      }
    }
  },

  retryLast: async () => {
    const messages = get().messages;
    const lastUserIndex = [...messages].reverse().findIndex((m) => m.role === 'user');
    if (lastUserIndex === -1) {
      return;
    }

    const actualIndex = messages.length - 1 - lastUserIndex;
    const targetUserMessage = messages[actualIndex];
    if (!targetUserMessage) {
      return;
    }

    const trimmedHistory = messages.slice(0, actualIndex);
    saveMessages(trimmedHistory);
    set({ messages: trimmedHistory });

    await get().sendMessage(targetUserMessage.content);
  },
}));

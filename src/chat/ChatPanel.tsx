import {
  AlertCircle,
  ArrowUp,
  AudioLines,
  Brain,
  Check,
  Copy,
  CornerUpLeft,
  Database,
  FileText,
  Folder,
  Globe,
  Hand,
  Loader2,
  Lock,
  Mic,
  MicOff,
  MoreHorizontal,
  PenLine,
  Pencil,
  Plus,
  RotateCcw,
  ShieldCheck,
  Square,
  Terminal,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from 'react';
import {
  cancelStt,
  formatMicError,
  getVoiceCapabilities,
  isTauriRuntime,
  listSttModels,
  speakReplyText,
  startMicAudioMonitor,
  startOfflineMicRecorder,
  stopSpeakingReply,
  transcribeWavOffline,
  type MicAudioMonitorHandle,
  type OfflineMicRecorderHandle,
} from '../adapters';
import { DotSphere, useOrbStore } from '../orb';
import { useAgentStore, useRegistryStore } from '../registry';
import { useAppStore } from '../store';
import { SelectDropdown, StatusBanner } from '../ui';
import { AttachmentChips, AttachmentCloudWarning } from './AttachmentChips';
import { getBrowserApprovalTitle, getToolRiskLabel, isBrowserTool } from './browserTools';
import { MarkdownContent } from './MarkdownContent';
import {
  hasLegacyLeakedHistory,
  resolveActiveProviderModel,
  stripInlineThinkTags,
  supportsThinkToggle,
  useChatStore,
} from './useChatStore';
import './ChatPanel.css';

const EXAMPLE_TASKS: readonly string[] = [
  'Summarize a document or note',
  'Draft a clear, polite email',
  'Brainstorm 5 ideas for a project',
] as const;

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function getSpeechRecognitionConstructor(): (new () => SpeechRecognitionInstance) | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const win = window as unknown as Record<string, unknown>;
  const ctor = win.SpeechRecognition ?? win.webkitSpeechRecognition;
  return typeof ctor === 'function' ? (ctor as new () => SpeechRecognitionInstance) : null;
}

function formatThinkingSeconds(ms?: number): string {
  if (typeof ms !== 'number' || ms <= 0) {
    return '0.0s';
  }
  return `${(ms / 1000).toFixed(1)}s`;
}

function sliceCurrentBatch<T>(items: readonly T[], batchSize: number): T[] {
  if (items.length === 0) {
    return [];
  }
  const count = ((items.length - 1) % batchSize) + 1;
  return items.slice(items.length - count);
}

export function ChatPanel(): ReactElement {
  const [draft, setDraft] = useState('');
  const [isMicListening, setIsMicListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);
  const [fadeTop, setFadeTop] = useState(false);
  const [fadeBottom, setFadeBottom] = useState(false);

  const [menuOpen, setMenuOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmAction, setConfirmAction] = useState<'clear' | 'delete' | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [replyTo, setReplyTo] = useState<{ id: string; snippet: string } | null>(null);

  const menuRef = useRef<HTMLDivElement>(null);
  const messagesListRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const pendingConsentClearRef = useRef(false);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const micMonitorRef = useRef<MicAudioMonitorHandle | null>(null);
  const offlineRecorderRef = useRef<OfflineMicRecorderHandle | null>(null);

  const isSheetOpen = useAppStore((state) => state.isSheetOpen);
  const toggleSheet = useAppStore((state) => state.toggleSheet);
  const setActiveView = useAppStore((state) => state.setActiveView);
  const setStageModeOpen = useAppStore((state) => state.setStageModeOpen);
  const cloudConsentByProvider = useAppStore((state) => state.cloudConsentByProvider);
  const ttsVoiceId = useAppStore((state) => state.ttsVoiceId);
  const sttLanguage = useAppStore((state) => state.sttLanguage);
  const sttModelId = useAppStore((state) => state.sttModelId);

  const agents = useAgentStore((state) => state.agents);
  const activeAgentId = useAgentStore((state) => state.activeAgentId);
  const setActiveAgent = useAgentStore((state) => state.setActiveAgent);

  const providerModels = useRegistryStore((state) => state.providerModels);
  const threads = useChatStore((state) => state.threads);
  const activeThreadId = useChatStore((state) => state.activeThreadId);
  const initializeChatStore = useChatStore((state) => state.initializeChatStore);
  const selectThread = useChatStore((state) => state.selectThread);
  const startNewChat = useChatStore((state) => state.startNewChat);
  const renameThread = useChatStore((state) => state.renameThread);
  const deleteThread = useChatStore((state) => state.deleteThread);
  const messages = useChatStore((state) => state.messages);
  const preferredModel = useChatStore((state) => state.activeModel);
  const setActiveModel = useChatStore((state) => state.setActiveModel);
  const deepThinking = useChatStore((state) => state.deepThinking);
  const toggleDeepThinking = useChatStore((state) => state.toggleDeepThinking);
  const isSending = useChatStore((state) => state.isSending);
  const isStreaming = useChatStore((state) => state.isStreaming);
  const isSlowLoading = useChatStore((state) => state.isSlowLoading);
  const pendingApproval = useChatStore((state) => state.pendingApproval);
  const pendingCloudConsent = useChatStore((state) => state.pendingCloudConsent);
  const pendingAttachmentCloudConsent = useChatStore(
    (state) => state.pendingAttachmentCloudConsent,
  );
  const stagedAttachments = useChatStore((state) => state.stagedAttachments);
  const attachmentError = useChatStore((state) => state.attachmentError);
  const pickAndStageAttachments = useChatStore((state) => state.pickAndStageAttachments);
  const stageDroppedFiles = useChatStore((state) => state.stageDroppedFiles);
  const removeStagedAttachment = useChatStore((state) => state.removeStagedAttachment);
  const clearAttachmentError = useChatStore((state) => state.clearAttachmentError);
  const sendMessage = useChatStore((state) => state.sendMessage);
  const stopStreaming = useChatStore((state) => state.stopStreaming);
  const retryLast = useChatStore((state) => state.retryLast);
  const editAndResendMessage = useChatStore((state) => state.editAndResendMessage);
  const clearHistory = useChatStore((state) => state.clearHistory);
  const respondToApproval = useChatStore((state) => state.respondToApproval);
  const respondToCloudConsent = useChatStore((state) => state.respondToCloudConsent);
  const respondToAttachmentCloudConsent = useChatStore(
    (state) => state.respondToAttachmentCloudConsent,
  );

  const orbState = useOrbStore((state) => state.state);
  const orbEnergy = useOrbStore((state) => state.energy);
  const audioBands = useOrbStore((state) => state.audioBands);
  const customOrbColor = useOrbStore((state) => state.customOrbColor);
  const reducedMotionOverride = useOrbStore((state) => state.reducedMotionOverride);
  const setOrbState = useOrbStore((state) => state.setState);
  const setOrbEnergy = useOrbStore((state) => state.setEnergy);
  const setAudioBands = useOrbStore((state) => state.setAudioBands);

  const activeAgentForModel = useAgentStore(
    (s) => s.agents.find((a) => a.id === s.activeAgentId) ?? s.agents[0],
  );
  const activeModel = useMemo(
    () => resolveActiveProviderModel(activeAgentForModel?.model ?? preferredModel),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [providerModels, activeAgentForModel?.model, preferredModel],
  );

  const modelOptions = useMemo(
    () =>
      providerModels.length > 0
        ? providerModels.map((m) => ({
            value: `${m.providerId}::${m.id}`,
            label: m.name,
          }))
        : [{ value: '', label: 'No model' }],
    [providerModels],
  );

  const activeModelValue = activeModel ? `${activeModel.providerId}::${activeModel.id}` : '';
  const showThinkToggle = useMemo(() => supportsThinkToggle(activeModel), [activeModel]);
  const showLegacyBanner = useMemo(() => hasLegacyLeakedHistory(messages), [messages]);

  const voiceCaps = useMemo(() => getVoiceCapabilities(), []);

  const updateScrollState = useCallback((): void => {
    const el = messagesListRef.current;
    if (!el) {
      return;
    }
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setFadeTop(el.scrollTop > 8);
    setFadeBottom(distanceFromBottom > 8);
    setShowJumpToLatest(distanceFromBottom > 72);
  }, []);

  const scrollToLatest = useCallback((): void => {
    const el = messagesEndRef.current;
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  }, []);

  useEffect(() => {
    if (!showJumpToLatest) {
      scrollToLatest();
    }
    updateScrollState();
  }, [messages, scrollToLatest, showJumpToLatest, updateScrollState]);

  useEffect(() => {
    if (!useChatStore.getState().hasInitialized) {
      void initializeChatStore();
    }
    return () => {
      recognitionRef.current?.stop();
      micMonitorRef.current?.stop();
      offlineRecorderRef.current?.cancel();
      cancelStt();
      stopSpeakingReply();
    };
  }, [initializeChatStore]);

  useEffect(() => {
    if (!menuOpen && confirmAction === null && !renaming) {
      return undefined;
    }
    const handlePointerDown = (event: MouseEvent): void => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
        setConfirmAction(null);
        setRenaming(false);
      }
    };
    const handleKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setMenuOpen(false);
        setConfirmAction(null);
        setRenaming(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [menuOpen, confirmAction, renaming]);

  const adjustInputHeight = (el: HTMLTextAreaElement | null): void => {
    if (!el) {
      return;
    }
    el.style.height = 'auto';
    el.style.height = `${String(Math.min(el.scrollHeight, 120))}px`;
  };

  const handleSubmit = (): void => {
    const trimmed = draft.trim();
    if (
      !trimmed ||
      isStreaming ||
      isSending ||
      pendingCloudConsent !== null ||
      pendingAttachmentCloudConsent !== null
    ) {
      return;
    }
    const payload = replyTo ? `> ${replyTo.snippet}\n\n${trimmed}` : trimmed;

    const currentAgent = agents.find((a) => a.id === activeAgentId);
    const resolvedForSend = resolveActiveProviderModel(currentAgent?.model ?? preferredModel);
    const hasStaged = stagedAttachments.length > 0;
    const hasImage = stagedAttachments.some((a) => a.kind === 'image');

    if (hasImage && resolvedForSend && !resolvedForSend.capabilities.vision) {
      void sendMessage(payload);
      return;
    }

    const needsConsent = Boolean(
      resolvedForSend &&
      !resolvedForSend.isLocal &&
      (!cloudConsentByProvider[resolvedForSend.providerId] || hasStaged),
    );

    if (needsConsent) {
      pendingConsentClearRef.current = true;
      void sendMessage(payload);
      return;
    }

    pendingConsentClearRef.current = false;
    setDraft('');
    setReplyTo(null);
    if (inputRef.current) {
      inputRef.current.style.height = 'auto';
    }
    setShowJumpToLatest(false);
    void sendMessage(payload);
  };

  const handleStartReply = (msgId: string, content: string): void => {
    const clean = content.replace(/\s+/g, ' ').trim();
    const snippet = clean.length > 96 ? `${clean.slice(0, 96)}...` : clean;
    setReplyTo({ id: msgId, snippet });
    inputRef.current?.focus();
  };

  const handleSaveEdit = (msgId: string): void => {
    const trimmed = editDraft.trim();
    if (!trimmed || isStreaming) {
      return;
    }
    setEditingMsgId(null);
    setEditDraft('');
    void editAndResendMessage(msgId, trimmed);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.nativeEvent.isComposing) {
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      handleSubmit();
    }
  };

  const handleInputChange = (value: string, target: HTMLTextAreaElement): void => {
    setDraft(value);
    adjustInputHeight(target);
    if (!isStreaming) {
      setOrbEnergy(value.trim().length > 0 ? 0.58 : 0.45);
    }
  };

  const stopMic = (keepNote = false): void => {
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    micMonitorRef.current?.stop();
    micMonitorRef.current = null;
    offlineRecorderRef.current?.cancel();
    offlineRecorderRef.current = null;
    setIsMicListening(false);
    setAudioBands({ low: 0, mid: 0, high: 0 });
    if (!keepNote) {
      setVoiceNote(null);
    }
    if (!isStreaming) {
      setOrbState('idle');
    }
  };

  const transcribeRecordedWav = async (wavBytes: Uint8Array, modelId: string): Promise<void> => {
    if (wavBytes.length <= 44) {
      return;
    }
    setVoiceNote('Transcribing locally...');
    setOrbState('thinking');
    try {
      const res = await transcribeWavOffline(wavBytes, modelId, sttLanguage);
      if (res.text) {
        setDraft((prev) => (prev.trim() ? `${prev.trim()} ${res.text}` : res.text));
        setVoiceNote(null);
      } else {
        setVoiceNote('No speech detected.');
      }
    } catch (err) {
      setVoiceNote(err instanceof Error ? err.message : 'Offline transcription failed.');
    } finally {
      if (!isStreaming) {
        setOrbState('idle');
      }
    }
  };

  const handleMicClick = async (): Promise<void> => {
    // Barge-in: immediately interrupt TTS read-aloud when user clicks mic.
    if (speakingMsgId !== null || orbState === 'speaking') {
      stopSpeakingReply();
      setSpeakingMsgId(null);
      setAudioBands({ low: 0, mid: 0, high: 0 });
      if (!isStreaming) {
        setOrbState('idle');
      }
    }

    if (isMicListening) {
      if (offlineRecorderRef.current) {
        const rec = offlineRecorderRef.current;
        offlineRecorderRef.current = null;
        setIsMicListening(false);
        const wav = await rec.stopAndGetWav();
        const st = await listSttModels().catch(() => null);
        const chosen =
          (sttModelId && st?.models.find((m) => m.id === sttModelId && m.installed)?.id) ??
          st?.models.find((m) => m.installed)?.id ??
          null;
        if (chosen && st?.whisperCliAvailable) {
          await transcribeRecordedWav(wav, chosen);
        } else {
          setVoiceNote(
            'Offline speech-to-text is not configured yet. Open Settings → Voice to install a model and whisper-cli.',
          );
          if (!isStreaming) {
            setOrbState('idle');
          }
        }
        return;
      }
      stopMic();
      return;
    }

    setVoiceNote(null);

    if (isTauriRuntime()) {
      const st = await listSttModels().catch(() => null);
      const chosen =
        (sttModelId && st?.models.find((m) => m.id === sttModelId && m.installed)?.id) ??
        st?.models.find((m) => m.installed)?.id ??
        null;
      if (chosen && st?.whisperCliAvailable) {
        try {
          const recorder = await startOfflineMicRecorder({
            onBands: (bands) => {
              setAudioBands(bands);
            },
            onAutoStop: (wav) => {
              offlineRecorderRef.current = null;
              setIsMicListening(false);
              void transcribeRecordedWav(wav, chosen);
            },
          });
          offlineRecorderRef.current = recorder;
          setIsMicListening(true);
          setOrbState('listening');
          return;
        } catch (err) {
          setVoiceNote(formatMicError(err));
          stopMic(true);
          return;
        }
      }
    }

    try {
      const monitor = await startMicAudioMonitor((bands) => {
        setAudioBands(bands);
      });
      micMonitorRef.current = monitor;
      setIsMicListening(true);
      setOrbState('listening');

      const SpeechCtor = getSpeechRecognitionConstructor();
      if (SpeechCtor) {
        const recognition = new SpeechCtor();
        recognition.continuous = false;
        recognition.interimResults = false;
        recognition.lang =
          sttLanguage === 'ta' ? 'ta-IN' : sttLanguage === 'en' ? 'en-US' : 'en-US';
        recognition.onresult = (event) => {
          const firstResult = event.results[0]?.[0]?.transcript ?? '';
          if (firstResult) {
            setDraft((prev) => (prev ? `${prev} ${firstResult}` : firstResult));
          }
        };
        recognition.onerror = () => {
          setVoiceNote(
            'Voice reaction only (no speech-to-text available). Install whisper-cli + a model in Settings → Voice.',
          );
          stopMic(true);
        };
        recognition.onend = () => {
          stopMic(true);
        };
        recognitionRef.current = recognition;
        recognition.start();
      } else {
        setVoiceNote(
          'Voice reaction only. For offline speech-to-text, install a model and whisper-cli in Settings → Voice.',
        );
      }
    } catch (err) {
      setVoiceNote(formatMicError(err));
      stopMic(true);
    }
  };

  const handleSpeakMessage = (msgId: string, content: string): void => {
    if (speakingMsgId === msgId) {
      stopSpeakingReply();
      setSpeakingMsgId(null);
      setAudioBands({ low: 0, mid: 0, high: 0 });
      if (!isStreaming) {
        setOrbState('idle');
      }
      return;
    }

    setVoiceNote(null);
    const started = speakReplyText(content, {
      voiceId: ttsVoiceId,
      onBands: (bands) => {
        setAudioBands(bands);
      },
      onStart: () => {
        setSpeakingMsgId(msgId);
        setOrbState('speaking');
      },
      onEnd: () => {
        setSpeakingMsgId(null);
        setAudioBands({ low: 0, mid: 0, high: 0 });
        if (!isStreaming) {
          setOrbState('idle');
        }
      },
      onError: (message) => {
        setSpeakingMsgId(null);
        setAudioBands({ low: 0, mid: 0, high: 0 });
        if (message) {
          setVoiceNote(message);
        }
        if (!isStreaming) {
          setOrbState('idle');
        }
      },
    });

    if (!started) {
      setVoiceNote('Text-to-speech is not available in this WebView.');
    }
  };

  const handleCopyMessage = (msgId: string, text: string): void => {
    void navigator.clipboard.writeText(text).then(() => {
      setCopiedMsgId(msgId);
      window.setTimeout(() => {
        setCopiedMsgId((prev) => (prev === msgId ? null : prev));
      }, 1400);
    });
  };

  const activeThreadTitle = threads.find((t) => t.id === activeThreadId)?.title ?? 'New Chat';

  const messageListClasses = [
    'chat-panel__messages',
    fadeTop ? 'chat-panel__messages--fade-top' : '',
    fadeBottom ? 'chat-panel__messages--fade-bottom' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const allChatSteps = useMemo(() => messages.flatMap((m) => m.steps ?? []), [messages]);
  const visibleInspectorSteps = useMemo(() => {
    const activePending = allChatSteps.filter(
      (s) => s.status === 'pending_approval' || s.status === 'running',
    );
    const completed = allChatSteps.filter(
      (s) => s.status !== 'pending_approval' && s.status !== 'running',
    );
    return [...sliceCurrentBatch(completed, 6), ...activePending];
  }, [allChatSteps]);
  const visibleFileSteps = useMemo(
    () =>
      sliceCurrentBatch(
        allChatSteps.filter((s) => s.name.includes('file')),
        7,
      ),
    [allChatSteps],
  );
  const visibleMemorySteps = useMemo(
    () =>
      sliceCurrentBatch(
        allChatSteps.filter((s) => s.name.includes('memory')),
        4,
      ),
    [allChatSteps],
  );

  const inspectorStatusLabel = pendingApproval
    ? 'Waiting for your approval'
    : isStreaming
      ? orbState === 'speaking'
        ? 'Writing'
        : orbState === 'acting'
          ? 'Running tool'
          : 'Thinking'
      : !activeModel
        ? 'Offline'
        : 'Ready';

  const agentOptions = useMemo(() => agents.map((a) => ({ value: a.id, label: a.name })), [agents]);

  return (
    <div className="v2-conv-shell">
      <aside
        className={`chat-panel${isSheetOpen ? ' chat-panel--open' : ''}`}
        aria-label="Chat panel"
        data-sheet-open={isSheetOpen}
      >
        <button
          type="button"
          className="chat-panel__grabber"
          onClick={toggleSheet}
          aria-expanded={isSheetOpen}
          aria-label={isSheetOpen ? 'Collapse chat sheet' : 'Expand chat sheet'}
        >
          <span className="chat-panel__grabber-pill" aria-hidden="true" />
        </button>

        <header className="chat-panel__header">
          <div className="chat-panel__thread-wrap">
            <SelectDropdown
              ariaLabel="Chat thread"
              variant="ghost"
              value={activeThreadId ?? 'default'}
              options={
                threads.length > 0
                  ? threads.map((t) => ({ value: t.id, label: t.title }))
                  : [{ value: 'default', label: 'New Chat' }]
              }
              onChange={(nextId) => {
                if (nextId !== 'default') {
                  void selectThread(nextId);
                }
              }}
            />
          </div>

          <div ref={menuRef} className="chat-panel__header-actions">
            <button
              type="button"
              className="chat-panel__icon-btn"
              disabled={isStreaming || isSending}
              title="New chat"
              aria-label="New chat"
              onClick={() => {
                void startNewChat().then(() => {
                  setActiveView('home');
                });
              }}
            >
              <Plus size={15} strokeWidth={1.75} aria-hidden="true" />
            </button>

            <button
              type="button"
              className="chat-panel__icon-btn"
              aria-expanded={menuOpen}
              aria-label="Chat options"
              title="Chat options"
              onClick={() => {
                setMenuOpen((prev) => !prev);
                setConfirmAction(null);
                setRenaming(false);
              }}
            >
              <MoreHorizontal size={15} strokeWidth={1.75} aria-hidden="true" />
            </button>

            {menuOpen && (
              <div className="chat-panel__menu" role="menu" aria-label="Chat menu">
                {renaming && activeThreadId ? (
                  <div className="chat-panel__menu-confirm">
                    <input
                      type="text"
                      className="dock-panel__sub-input"
                      aria-label="Rename chat title"
                      value={renameDraft}
                      onChange={(event) => {
                        setRenameDraft(event.target.value);
                      }}
                    />
                    <div className="chat-step__actions">
                      <button
                        type="button"
                        className="chat-step__approve"
                        onClick={() => {
                          void renameThread(activeThreadId, renameDraft);
                          setRenaming(false);
                          setMenuOpen(false);
                        }}
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        className="chat-step__deny"
                        onClick={() => {
                          setRenaming(false);
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    className="chat-panel__menu-item"
                    disabled={!activeThreadId}
                    onClick={() => {
                      setRenameDraft(activeThreadTitle);
                      setRenaming(true);
                    }}
                  >
                    Rename chat
                  </button>
                )}

                {confirmAction === 'clear' ? (
                  <div className="chat-panel__menu-confirm">
                    <span>Clear messages in this chat?</span>
                    <div className="chat-step__actions">
                      <button
                        type="button"
                        className="chat-step__approve"
                        onClick={() => {
                          clearHistory();
                          setConfirmAction(null);
                          setMenuOpen(false);
                        }}
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        className="chat-step__deny"
                        onClick={() => {
                          setConfirmAction(null);
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    className="chat-panel__menu-item"
                    disabled={messages.length === 0 || isStreaming}
                    onClick={() => {
                      setConfirmAction('clear');
                    }}
                  >
                    Clear chat
                  </button>
                )}

                {confirmAction === 'delete' && activeThreadId ? (
                  <div
                    className="chat-panel__menu-confirm"
                    role="alertdialog"
                    aria-label="Delete chat confirmation"
                  >
                    <div className="chat-panel__menu-confirm-head">
                      <span className="chat-panel__menu-confirm-icon" aria-hidden="true">
                        <Trash2 size={14} strokeWidth={1.75} />
                      </span>
                      <div className="chat-panel__menu-confirm-copy">
                        <span className="chat-panel__menu-confirm-title">Delete chat?</span>
                        <span className="chat-panel__menu-confirm-sub">Removed permanently.</span>
                      </div>
                    </div>
                    <div className="chat-panel__menu-confirm-actions">
                      <button
                        type="button"
                        className="chat-panel__confirm-cancel"
                        onClick={() => {
                          setConfirmAction(null);
                        }}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="chat-panel__confirm-danger"
                        onClick={() => {
                          void deleteThread(activeThreadId).then(() => {
                            setActiveView('home');
                          });
                          setConfirmAction(null);
                          setMenuOpen(false);
                        }}
                      >
                        Confirm
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    className="chat-panel__menu-item chat-panel__menu-item--danger"
                    disabled={!activeThreadId || isStreaming}
                    onClick={() => {
                      setConfirmAction('delete');
                    }}
                  >
                    Delete chat
                  </button>
                )}
              </div>
            )}
          </div>
        </header>

        {showLegacyBanner && (
          <StatusBanner
            variant="warning"
            message="Older saved replies may include leaked reasoning."
            actionLabel="Clear old chat"
            onAction={() => {
              clearHistory();
            }}
          />
        )}

        {pendingCloudConsent && (
          <div className="chat-panel__legacy-banner" role="alertdialog" aria-label="Cloud consent">
            <span>
              Sending to <strong>{pendingCloudConsent.providerName}</strong> (Cloud): your chat,
              connected file contents, and saved memories may be sent to this provider.
            </span>
            <div className="chat-step__actions">
              <button
                type="button"
                className="chat-step__approve"
                onClick={() => {
                  if (pendingConsentClearRef.current) {
                    pendingConsentClearRef.current = false;
                    setDraft('');
                    setReplyTo(null);
                    if (inputRef.current) {
                      inputRef.current.style.height = 'auto';
                    }
                    setShowJumpToLatest(false);
                  }
                  respondToCloudConsent(true);
                }}
              >
                Agree & Send
              </button>
              <button
                type="button"
                className="chat-step__deny"
                onClick={() => {
                  pendingConsentClearRef.current = false;
                  respondToCloudConsent(false);
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {pendingAttachmentCloudConsent && (
          <AttachmentCloudWarning
            providerName={pendingAttachmentCloudConsent.providerName}
            modelName={pendingAttachmentCloudConsent.modelName}
            files={pendingAttachmentCloudConsent.files}
            onConfirm={() => {
              if (pendingConsentClearRef.current) {
                pendingConsentClearRef.current = false;
                setDraft('');
                setReplyTo(null);
                if (inputRef.current) {
                  inputRef.current.style.height = 'auto';
                }
                setShowJumpToLatest(false);
              }
              respondToAttachmentCloudConsent(true);
            }}
            onCancel={() => {
              pendingConsentClearRef.current = false;
              respondToAttachmentCloudConsent(false);
            }}
          />
        )}

        <div className="chat-panel__messages-wrap">
          <div
            ref={messagesListRef}
            className={messageListClasses}
            role="log"
            aria-live="polite"
            aria-label="Chat messages"
            onScroll={updateScrollState}
          >
            {messages.length === 0 ? (
              <div className="chat-panel__welcome">
                <p className="chat-panel__welcome-title">How can I help today?</p>
                <div className="chat-panel__examples">
                  {EXAMPLE_TASKS.map((task) => (
                    <button
                      key={task}
                      type="button"
                      className="chat-panel__example"
                      disabled={isStreaming || isSending}
                      onClick={() => {
                        void sendMessage(task);
                      }}
                    >
                      {task}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => {
                const display =
                  msg.role === 'assistant'
                    ? stripInlineThinkTags(msg.content)
                    : { content: msg.content, inlineThinking: '' };
                const combinedThinking = [msg.thinking ?? '', display.inlineThinking]
                  .filter((part) => part.length > 0)
                  .join('\n\n');

                return (
                  <article
                    key={msg.id}
                    className={`chat-msg chat-msg--${msg.role}${editingMsgId === msg.id ? ' chat-msg--editing' : ''}${msg.status === 'error' ? ' chat-msg--error' : ''}`}
                  >
                    {combinedThinking.length > 0 && (
                      <details className="chat-msg__thinking-box">
                        <summary className="chat-msg__thinking-summary">
                          {msg.status === 'streaming' && display.content.length === 0
                            ? `Thinking · ${formatThinkingSeconds(msg.thinkingMs)}`
                            : `Thought for ${formatThinkingSeconds(msg.thinkingMs)}`}
                        </summary>
                        <div className="chat-msg__thinking-content">{combinedThinking}</div>
                      </details>
                    )}

                    {msg.steps && msg.steps.length > 0 && (
                      <div className="chat-msg__steps">
                        {msg.steps.map((step) => {
                          const isPending =
                            pendingApproval?.stepId === step.id ||
                            step.status === 'pending_approval';
                          const isError = step.status === 'error' || step.status === 'denied';
                          if (pendingApproval?.stepId === step.id) {
                            const ApprovalIcon =
                              step.name === 'web_search' ||
                              step.name === 'open_in_chrome' ||
                              isBrowserTool(step.name)
                                ? Globe
                                : step.name === 'list_files'
                                  ? Folder
                                  : step.name === 'read_file' || step.name === 'write_file'
                                    ? FileText
                                    : step.name === 'delete_file'
                                      ? Trash2
                                      : step.name === 'save_memory' || step.name === 'memory_search'
                                        ? Database
                                        : Terminal;
                            const approvalTitle = isBrowserTool(step.name)
                              ? getBrowserApprovalTitle(step.name)
                              : step.name === 'web_search'
                                ? 'Allow Studio AI to search the web?'
                                : step.name === 'open_in_chrome'
                                  ? 'Allow Studio AI to open Google Chrome?'
                                  : step.name === 'list_files'
                                    ? 'Allow Studio AI to list files?'
                                    : step.name === 'read_file'
                                      ? 'Allow Studio AI to read this file?'
                                      : step.name === 'write_file'
                                        ? 'Allow Studio AI to create or edit this file?'
                                        : step.name === 'delete_file'
                                          ? 'Allow Studio AI to delete this file?'
                                          : step.name === 'save_memory'
                                            ? 'Allow Studio AI to save to memory?'
                                            : 'Allow Studio AI to run this tool?';
                            const riskLabel = getToolRiskLabel(step.name);
                            const approvalArgs = pendingApproval.args;
                            let targetSite = 'Local device';
                            if (step.name === 'web_search') {
                              targetSite = 'api.search.brave.com';
                            } else if (
                              step.name === 'open_in_chrome' ||
                              step.name === 'browser_open' ||
                              step.name === 'browser_download'
                            ) {
                              const rawUrl =
                                typeof approvalArgs.url === 'string' ? approvalArgs.url.trim() : '';
                              if (rawUrl) {
                                try {
                                  targetSite = new URL(rawUrl).hostname || rawUrl;
                                } catch {
                                  targetSite = rawUrl;
                                }
                              } else {
                                targetSite =
                                  step.name === 'open_in_chrome' ? 'google.com' : 'Browser page';
                              }
                            } else if (step.name === 'browser_search') {
                              targetSite = 'html.duckduckgo.com';
                            } else if (isBrowserTool(step.name)) {
                              targetSite = 'Browser tab';
                            } else if (
                              step.name === 'save_memory' ||
                              step.name === 'memory_search'
                            ) {
                              targetSite = 'Local SQLite';
                            }
                            const showCloudWarning =
                              isBrowserTool(step.name) &&
                              activeModel !== null &&
                              !activeModel.isLocal;
                            const hasArgs = Object.keys(approvalArgs).length > 0;
                            const dataPreview = hasArgs
                              ? JSON.stringify(approvalArgs, null, 2)
                              : '(none)';
                            return (
                              <div
                                key={step.id}
                                className="chat-approval-card"
                                role="region"
                                aria-label="Approval required"
                              >
                                <div className="chat-approval-card__header">
                                  <span className="chat-approval-card__icon" aria-hidden="true">
                                    <ApprovalIcon size={16} strokeWidth={1.75} />
                                  </span>
                                  <div className="chat-approval-card__body">
                                    <div className="chat-approval-card__title-row">
                                      <p className="chat-approval-card__title">{approvalTitle}</p>
                                      <span className="chat-approval-card__badges">
                                        <span className="chat-approval-card__risk">
                                          {riskLabel}
                                        </span>
                                        <span className="chat-approval-card__waiting">
                                          Waiting for you
                                        </span>
                                      </span>
                                    </div>
                                    <p className="chat-approval-card__detail">
                                      {targetSite} · {step.description}
                                    </p>
                                    {showCloudWarning && (
                                      <p className="chat-approval-card__detail" role="alert">
                                        Page content will be sent to cloud model {activeModel.name}.
                                      </p>
                                    )}
                                  </div>
                                </div>
                                <div className="chat-approval-card__footer">
                                  <details className="chat-approval-card__data">
                                    <summary className="chat-approval-card__data-summary">
                                      Data being sent
                                    </summary>
                                    <pre className="chat-approval-card__data-pre">
                                      {dataPreview}
                                    </pre>
                                  </details>
                                  <div className="chat-approval-card__actions">
                                    <button
                                      type="button"
                                      className="chat-approval-card__deny"
                                      onClick={() => {
                                        respondToApproval(false);
                                      }}
                                    >
                                      Deny
                                    </button>
                                    <button
                                      type="button"
                                      className="chat-approval-card__approve"
                                      aria-label="Approve"
                                      onKeyDown={(event) => {
                                        if (event.key === 'Enter') {
                                          event.preventDefault();
                                          event.stopPropagation();
                                        }
                                      }}
                                      onClick={() => {
                                        respondToApproval(true);
                                      }}
                                    >
                                      Approve once
                                    </button>
                                  </div>
                                </div>
                              </div>
                            );
                          }
                          const stepLabel =
                            step.status === 'done'
                              ? 'Done'
                              : step.status === 'running'
                                ? 'Running'
                                : step.status === 'pending_approval'
                                  ? 'Waiting for approval'
                                  : step.status === 'denied'
                                    ? 'Denied'
                                    : 'Error';
                          return (
                            <div
                              key={step.id}
                              className={`chat-step${isPending ? ' chat-step--pending' : ''}${step.status === 'done' ? ' chat-step--done' : ''}${isError ? ' chat-step--error' : ''}`}
                            >
                              <div className="chat-step__row">
                                <span>{step.description}</span>
                                <span className="chat-step__status">
                                  {step.status === 'running' && (
                                    <Loader2
                                      size={12}
                                      strokeWidth={1.75}
                                      className="chat-spin"
                                      aria-hidden="true"
                                    />
                                  )}
                                  {step.status === 'pending_approval' && (
                                    <Hand size={12} strokeWidth={1.75} aria-hidden="true" />
                                  )}
                                  {step.status === 'done' && (
                                    <Check size={12} strokeWidth={1.75} aria-hidden="true" />
                                  )}
                                  {isError && (
                                    <AlertCircle size={12} strokeWidth={1.75} aria-hidden="true" />
                                  )}
                                  <span>{stepLabel}</span>
                                </span>
                              </div>
                              {isError && step.output && (
                                <p className="chat-step__error-detail" role="alert">
                                  {step.output}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {msg.status === 'streaming' &&
                    display.content.length === 0 &&
                    combinedThinking.length === 0 ? (
                      <span className="chat-msg__thinking">
                        <Loader2
                          size={14}
                          strokeWidth={1.75}
                          className="chat-spin"
                          aria-hidden="true"
                        />
                        <span>
                          {isSlowLoading ? 'Model is loading or thinking...' : 'Thinking...'}
                        </span>
                      </span>
                    ) : display.content.length > 0 ? (
                      msg.role === 'assistant' ? (
                        <div className="chat-msg__assistant-body">
                          <MarkdownContent content={display.content} />
                        </div>
                      ) : editingMsgId === msg.id ? (
                        <div className="chat-msg__edit-box">
                          <textarea
                            className="chat-msg__edit-input"
                            aria-label="Edit message"
                            rows={5}
                            value={editDraft}
                            onChange={(event) => {
                              setEditDraft(event.target.value);
                            }}
                            onKeyDown={(event) => {
                              if (event.nativeEvent.isComposing) {
                                return;
                              }
                              if (event.key === 'Enter' && !event.shiftKey) {
                                event.preventDefault();
                                handleSaveEdit(msg.id);
                              } else if (event.key === 'Escape') {
                                event.preventDefault();
                                setEditingMsgId(null);
                              }
                            }}
                          />
                          <div className="chat-msg__edit-actions">
                            <button
                              type="button"
                              className="chat-step__deny"
                              onClick={() => {
                                setEditingMsgId(null);
                              }}
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              className="chat-step__approve"
                              disabled={!editDraft.trim() || isStreaming}
                              onClick={() => {
                                handleSaveEdit(msg.id);
                              }}
                            >
                              Save &amp; Send
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          {msg.attachments && msg.attachments.length > 0 && (
                            <AttachmentChips items={msg.attachments} />
                          )}
                          <div className="chat-msg__user-bubble">{display.content}</div>
                        </>
                      )
                    ) : null}

                    {msg.role === 'user' && editingMsgId !== msg.id && (
                      <div className="chat-msg__actions chat-msg__actions--user">
                        <span className="chat-msg__time">
                          {new Date(msg.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                        <button
                          type="button"
                          className="chat-msg__action-btn"
                          aria-label="Copy message"
                          title="Copy message"
                          onClick={() => {
                            handleCopyMessage(msg.id, display.content);
                          }}
                        >
                          <Copy size={12} strokeWidth={1.75} aria-hidden="true" />
                          <span>{copiedMsgId === msg.id ? 'Copied' : 'Copy'}</span>
                        </button>
                        <button
                          type="button"
                          className="chat-msg__action-btn"
                          aria-label="Edit message"
                          title="Edit message"
                          disabled={isStreaming || isSending}
                          onClick={() => {
                            setEditingMsgId(msg.id);
                            setEditDraft(display.content);
                          }}
                        >
                          <Pencil size={12} strokeWidth={1.75} aria-hidden="true" />
                          <span>Edit</span>
                        </button>
                      </div>
                    )}

                    {msg.status === 'stopped' && (
                      <span className="chat-msg__status-badge">
                        <Square size={11} strokeWidth={1.75} aria-hidden="true" />
                        <span>Stopped</span>
                      </span>
                    )}

                    {msg.status === 'error' && (
                      <span className="chat-msg__status-badge">
                        <AlertCircle size={12} strokeWidth={1.75} aria-hidden="true" />
                        <span>Error</span>
                      </span>
                    )}

                    {msg.role === 'assistant' && msg.status !== 'streaming' && (
                      <div className="chat-msg__actions">
                        {display.content.length > 0 && (
                          <button
                            type="button"
                            className="chat-msg__action-btn"
                            title="Copy reply"
                            onClick={() => {
                              handleCopyMessage(msg.id, display.content);
                            }}
                          >
                            <Copy size={12} strokeWidth={1.75} aria-hidden="true" />
                            <span>{copiedMsgId === msg.id ? 'Copied' : 'Copy'}</span>
                          </button>
                        )}
                        {display.content.length > 0 && msg.status !== 'error' && (
                          <button
                            type="button"
                            className="chat-msg__action-btn"
                            title="Reply to this message"
                            onClick={() => {
                              handleStartReply(msg.id, display.content);
                            }}
                          >
                            <CornerUpLeft size={12} strokeWidth={1.75} aria-hidden="true" />
                            <span>Reply</span>
                          </button>
                        )}
                        <button
                          type="button"
                          className="chat-msg__action-btn"
                          title="Retry this prompt"
                          disabled={isStreaming || isSending}
                          onClick={() => {
                            void retryLast(msg.id);
                          }}
                        >
                          <RotateCcw size={12} strokeWidth={1.75} aria-hidden="true" />
                          <span>Retry</span>
                        </button>
                        {display.content.length > 0 &&
                          msg.status !== 'error' &&
                          voiceCaps.hasSpeechSynthesis && (
                            <button
                              type="button"
                              className="chat-msg__action-btn"
                              title={
                                speakingMsgId === msg.id ? 'Stop speaking' : 'Read reply aloud'
                              }
                              onClick={() => {
                                handleSpeakMessage(msg.id, display.content);
                              }}
                            >
                              <Volume2 size={12} strokeWidth={1.75} aria-hidden="true" />
                              <span>{speakingMsgId === msg.id ? 'Stop voice' : 'Speak'}</span>
                            </button>
                          )}
                        <span className="chat-msg__time">
                          {new Date(msg.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                    )}
                  </article>
                );
              })
            )}
            <div ref={messagesEndRef} />
          </div>

          {showJumpToLatest && (
            <button
              type="button"
              className="chat-panel__jump-btn"
              title="Jump to latest message"
              aria-label="Jump to latest"
              onClick={() => {
                setShowJumpToLatest(false);
                scrollToLatest();
              }}
            >
              ↓ Latest
            </button>
          )}
        </div>

        {voiceNote && <div className="chat-panel__voice-note">{voiceNote}</div>}

        {replyTo && (
          <div className="chat-panel__reply-banner" role="status">
            <span className="chat-panel__reply-text">
              <CornerUpLeft size={12} strokeWidth={1.75} aria-hidden="true" />
              <span>Replying to: {replyTo.snippet}</span>
            </span>
            <button
              type="button"
              className="chat-panel__reply-close"
              aria-label="Dismiss reply"
              onClick={() => {
                setReplyTo(null);
              }}
            >
              <X size={13} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        )}

        <div
          className="chat-panel__composer"
          onDragOver={(event) => {
            event.preventDefault();
          }}
          onDrop={(event) => {
            event.preventDefault();
            const dropped = Array.from(event.dataTransfer.files);
            if (dropped.length > 0) {
              void stageDroppedFiles(dropped);
            }
          }}
        >
          <AttachmentChips
            items={stagedAttachments}
            modelSupportsVision={activeModel?.capabilities.vision ?? true}
            onRemove={(id) => {
              void removeStagedAttachment(id);
            }}
          />

          {attachmentError && (
            <StatusBanner
              variant="error"
              message={attachmentError}
              actionLabel="Dismiss"
              onAction={clearAttachmentError}
            />
          )}

          <textarea
            ref={inputRef}
            rows={1}
            className="chat-panel__input"
            value={draft}
            placeholder="Ask anything"
            aria-label="Chat message input"
            onChange={(event) => {
              handleInputChange(event.target.value, event.currentTarget);
            }}
            onKeyDown={handleKeyDown}
          />

          <div className="chat-panel__composer-row">
            <div className="chat-panel__model-picker">
              <button
                type="button"
                className="v2-composer__circle-btn"
                title="Attach text, code, PDF, Word, or image files"
                aria-label="Attach files"
                disabled={isStreaming || isSending}
                onClick={() => {
                  void pickAndStageAttachments();
                }}
              >
                <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
              </button>

              <SelectDropdown
                ariaLabel="Active agent"
                variant="pill"
                value={activeAgentId}
                options={agentOptions}
                onChange={(nextId) => {
                  setActiveAgent(nextId);
                }}
              />

              {providerModels.length > 0 ? (
                <SelectDropdown
                  ariaLabel="Active model"
                  variant="pill"
                  dotKind={activeModel ? (activeModel.isLocal ? 'local' : 'cloud') : null}
                  title={
                    activeModel
                      ? `${activeModel.name} (${activeModel.isLocal ? 'Local' : 'Cloud'})`
                      : 'No model connected'
                  }
                  value={activeModelValue}
                  options={modelOptions}
                  onChange={(nextVal) => {
                    setActiveModel(nextVal || null);
                  }}
                />
              ) : (
                <button
                  type="button"
                  className="v2-composer__pill-btn"
                  onClick={() => {
                    useAppStore.getState().setActiveScreen('models');
                  }}
                >
                  No model connected
                </button>
              )}
            </div>

            <div className="chat-panel__composer-controls">
              <button
                type="button"
                className="chat-panel__icon-btn"
                title="Stage mode"
                aria-label="Stage mode"
                onClick={() => {
                  setStageModeOpen(true);
                }}
              >
                <AudioLines size={15} strokeWidth={1.75} aria-hidden="true" />
              </button>
              {showThinkToggle && (
                <button
                  type="button"
                  className={`chat-panel__icon-btn${deepThinking ? ' chat-panel__icon-btn--active' : ''}`}
                  aria-pressed={deepThinking}
                  title={
                    deepThinking
                      ? 'Deep thinking is on (slower, shows reasoning)'
                      : 'Deep thinking is off (fast mode)'
                  }
                  aria-label="Deep thinking"
                  onClick={toggleDeepThinking}
                >
                  <Brain size={15} strokeWidth={1.75} aria-hidden="true" />
                </button>
              )}

              <button
                type="button"
                className={`chat-panel__icon-btn${isMicListening ? ' chat-panel__icon-btn--listening' : ''}`}
                disabled={!voiceCaps.hasMicAnalyser || isStreaming}
                title={
                  voiceCaps.hasMicAnalyser
                    ? isMicListening
                      ? 'Stop voice reaction'
                      : 'Voice reaction only'
                    : 'Voice reaction only (microphone unavailable)'
                }
                aria-label={
                  voiceCaps.hasMicAnalyser
                    ? isMicListening
                      ? 'Stop voice reaction'
                      : 'Voice reaction only'
                    : 'Voice reaction only (microphone unavailable)'
                }
                onClick={() => {
                  void handleMicClick();
                }}
              >
                {isMicListening ? (
                  <MicOff size={15} strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <Mic size={15} strokeWidth={1.75} aria-hidden="true" />
                )}
              </button>

              {isStreaming ? (
                <button
                  type="button"
                  className="chat-panel__icon-btn chat-panel__icon-btn--stop"
                  title="Stop generating"
                  aria-label="Stop generating"
                  onClick={stopStreaming}
                >
                  <Square size={13} strokeWidth={2} aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="button"
                  className="chat-panel__icon-btn chat-panel__icon-btn--primary"
                  disabled={draft.trim().length === 0 || isSending || pendingCloudConsent !== null}
                  title="Send message (Enter)"
                  aria-label="Send message"
                  onClick={handleSubmit}
                >
                  <ArrowUp size={15} strokeWidth={2} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </div>
      </aside>

      <aside className="v2-inspector" aria-label="Activity inspector">
        <div className="v2-inspector__orb-section">
          <DotSphere
            size={160}
            state={orbState}
            energy={orbEnergy}
            audioBands={audioBands}
            color={customOrbColor}
            reducedMotion={reducedMotionOverride}
          />
          <span className="v2-inspector__state">{inspectorStatusLabel}</span>
        </div>

        <div className="v2-inspector__scroll">
          <div className="v2-inspector__section">
            <div className="v2-inspector__label">Steps</div>
            <div className="v2-inspector__steps">
              {activeModel && (
                <div className="v2-inspector__step">
                  <Check size={14} strokeWidth={1.75} aria-hidden="true" />
                  <span>
                    Loaded {activeModel.isLocal ? 'local' : 'cloud'} model {activeModel.name}
                  </span>
                </div>
              )}
              {visibleInspectorSteps.map((step) => (
                <div key={step.id} className="v2-inspector__step">
                  {step.status === 'done' ? (
                    <Check size={14} strokeWidth={1.75} aria-hidden="true" />
                  ) : step.status === 'pending_approval' ? (
                    <Lock size={14} strokeWidth={1.75} aria-hidden="true" />
                  ) : step.status === 'running' ? (
                    <Loader2
                      size={14}
                      strokeWidth={1.75}
                      className="chat-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <AlertCircle size={14} strokeWidth={1.75} aria-hidden="true" />
                  )}
                  <span>{step.description}</span>
                </div>
              ))}
              {isStreaming && (
                <div className="v2-inspector__step">
                  <PenLine size={14} strokeWidth={1.75} aria-hidden="true" />
                  <span>{inspectorStatusLabel}</span>
                </div>
              )}
            </div>
          </div>

          <div className="v2-inspector__section">
            <div className="v2-inspector__label">Files in this chat</div>
            {visibleFileSteps.length > 0 ? (
              visibleFileSteps.map((s) => (
                <div key={s.id} className="v2-inspector__card">
                  <FileText size={14} strokeWidth={1.75} aria-hidden="true" />
                  <span>{s.description}</span>
                </div>
              ))
            ) : (
              <div className="v2-inspector__empty">No files referenced</div>
            )}
          </div>

          <div className="v2-inspector__section">
            <div className="v2-inspector__label">Memory used</div>
            {visibleMemorySteps.length > 0 ? (
              visibleMemorySteps.map((s) => (
                <div key={s.id} className="v2-inspector__card">
                  <Database size={14} strokeWidth={1.75} aria-hidden="true" />
                  <span>{s.description}</span>
                </div>
              ))
            ) : (
              <div className="v2-inspector__empty">No memory used in this chat</div>
            )}
          </div>
        </div>

        <footer className="v2-inspector__footer">
          <ShieldCheck size={14} strokeWidth={1.75} aria-hidden="true" />
          <span>
            {!activeModel
              ? 'Offline · No model connected'
              : activeModel.isLocal
                ? 'Runs on this device'
                : 'Cloud provider'}
          </span>
        </footer>
      </aside>
    </div>
  );
}

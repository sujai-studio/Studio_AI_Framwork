import {
  AlertCircle,
  ArrowUp,
  AudioLines,
  Brain,
  FileText,
  FolderKanban,
  Mail,
  Mic,
  MicOff,
  Plus,
  Square,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import {
  cancelStt,
  formatMicError,
  getVoiceCapabilities,
  isTauriRuntime,
  listSttModels,
  startMicAudioMonitor,
  startOfflineMicRecorder,
  stopSpeakingReply,
  transcribeWavOffline,
  type MicAudioMonitorHandle,
  type OfflineMicRecorderHandle,
} from '../adapters';
import {
  AttachmentChips,
  AttachmentCloudWarning,
  resolveActiveProviderModel,
  supportsThinkToggle,
  useChatStore,
} from '../chat';
import { DotSphere, useOrbStore } from '../orb';
import { useAgentStore, useRegistryStore } from '../registry';
import { useAppStore } from '../store';
import { SelectDropdown, StatusBanner } from '../ui';
import { getTimeGreeting } from './greeting';
import './HomeView.css';

interface ExampleCardConfig {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly prompt: string;
  readonly icon: typeof FolderKanban;
}

const EXAMPLE_CARDS: readonly ExampleCardConfig[] = [
  {
    id: 'plan',
    title: 'Plan a project',
    description: 'Break down milestones, owners, and open technical risks.',
    prompt: 'Break down milestones, owners, and open technical risks for my next project.',
    icon: FolderKanban,
  },
  {
    id: 'reply',
    title: 'Draft a reply',
    description: 'Write a clear, concise response in your preferred tone.',
    prompt: 'Draft a clear, polite reply to this message:',
    icon: Mail,
  },
  {
    id: 'summarise',
    title: 'Summarise text',
    description: 'Distill notes, transcripts, or local files into key points.',
    prompt: 'Summarise the following notes into key action items:',
    icon: FileText,
  },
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

export function HomeView(): ReactElement {
  const [draft, setDraft] = useState('');
  const [isMicListening, setIsMicListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const micMonitorRef = useRef<MicAudioMonitorHandle | null>(null);
  const offlineRecorderRef = useRef<OfflineMicRecorderHandle | null>(null);

  const userName = useAppStore((s) => s.userName);
  const setActiveScreen = useAppStore((s) => s.setActiveScreen);
  const setStageModeOpen = useAppStore((s) => s.setStageModeOpen);
  const cloudConsentByProvider = useAppStore((s) => s.cloudConsentByProvider);
  const sttLanguage = useAppStore((s) => s.sttLanguage);
  const sttModelId = useAppStore((s) => s.sttModelId);

  const agents = useAgentStore((s) => s.agents);
  const activeAgentId = useAgentStore((s) => s.activeAgentId);
  const setActiveAgent = useAgentStore((s) => s.setActiveAgent);

  const providerModels = useRegistryStore((s) => s.providerModels);
  const modelsStatus = useRegistryStore((s) => s.modelsStatus);
  const modelsError = useRegistryStore((s) => s.modelsError);
  const refreshAllModels = useRegistryStore((s) => s.refreshAllModels);

  const preferredModel = useChatStore((s) => s.activeModel);
  const setActiveModel = useChatStore((s) => s.setActiveModel);
  const deepThinking = useChatStore((s) => s.deepThinking);
  const toggleDeepThinking = useChatStore((s) => s.toggleDeepThinking);
  const isSending = useChatStore((s) => s.isSending);
  const isStreaming = useChatStore((s) => s.isStreaming);
  const stagedAttachments = useChatStore((s) => s.stagedAttachments);
  const attachmentError = useChatStore((s) => s.attachmentError);
  const pickAndStageAttachments = useChatStore((s) => s.pickAndStageAttachments);
  const stageDroppedFiles = useChatStore((s) => s.stageDroppedFiles);
  const removeStagedAttachment = useChatStore((s) => s.removeStagedAttachment);
  const clearAttachmentError = useChatStore((s) => s.clearAttachmentError);
  const pendingCloudConsent = useChatStore((s) => s.pendingCloudConsent);
  const respondToCloudConsent = useChatStore((s) => s.respondToCloudConsent);
  const pendingAttachmentCloudConsent = useChatStore((s) => s.pendingAttachmentCloudConsent);
  const respondToAttachmentCloudConsent = useChatStore((s) => s.respondToAttachmentCloudConsent);
  const sendMessage = useChatStore((s) => s.sendMessage);
  const stopStreaming = useChatStore((s) => s.stopStreaming);

  const orbState = useOrbStore((s) => s.state);
  const orbEnergy = useOrbStore((s) => s.energy);
  const audioBands = useOrbStore((s) => s.audioBands);
  const customOrbColor = useOrbStore((s) => s.customOrbColor);
  const reducedMotionOverride = useOrbStore((s) => s.reducedMotionOverride);
  const setOrbState = useOrbStore((s) => s.setState);
  const setOrbEnergy = useOrbStore((s) => s.setEnergy);
  const setAudioBands = useOrbStore((s) => s.setAudioBands);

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
      providerModels.map((model) => ({
        value: `${model.providerId}::${model.id}`,
        label: `${model.name}, ${model.isLocal ? 'Local' : 'Cloud'}`,
        dot: model.isLocal ? 'local' : 'cloud',
      })),
    [providerModels],
  );

  const agentOptions = useMemo(() => agents.map((a) => ({ value: a.id, label: a.name })), [agents]);

  const activeModelKey = activeModel ? `${activeModel.providerId}::${activeModel.id}` : '';
  const showDeepThinking = supportsThinkToggle(activeModel);

  const greetingText = useMemo(() => {
    const base = getTimeGreeting();
    const cleanName = userName.trim();
    return cleanName ? `${base}, ${cleanName}` : base;
  }, [userName]);

  useEffect(() => {
    return () => {
      if (recognitionRef.current || micMonitorRef.current || offlineRecorderRef.current) {
        recognitionRef.current?.stop();
        micMonitorRef.current?.stop();
        offlineRecorderRef.current?.cancel();
        cancelStt();
        setAudioBands({ low: 0, mid: 0, high: 0 });
        setOrbState('idle');
        setOrbEnergy(0.42);
      }
    };
  }, [setAudioBands, setOrbEnergy, setOrbState]);

  const stopMic = (): void => {
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    micMonitorRef.current?.stop();
    micMonitorRef.current = null;
    offlineRecorderRef.current?.cancel();
    offlineRecorderRef.current = null;
    setIsMicListening(false);
    setAudioBands({ low: 0, mid: 0, high: 0 });
    setOrbState('idle');
    setOrbEnergy(0.42);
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
      setOrbState('idle');
      setOrbEnergy(0.42);
    }
  };

  const handleToggleMic = async (): Promise<void> => {
    // Barge-in: interrupt any active TTS immediately when starting mic input.
    if (orbState === 'speaking') {
      stopSpeakingReply();
      setAudioBands({ low: 0, mid: 0, high: 0 });
      setOrbState('idle');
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
          setOrbState('idle');
          setOrbEnergy(0.42);
        }
        return;
      }
      stopMic();
      return;
    }

    const voiceCaps = getVoiceCapabilities();
    if (!voiceCaps.hasMicAnalyser && !voiceCaps.hasSpeechRecognition) {
      setVoiceNote('Microphone input is not available in this environment.');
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
          setOrbEnergy(0.68);
          return;
        } catch (err) {
          setVoiceNote(formatMicError(err));
          stopMic();
          return;
        }
      }
    }

    setIsMicListening(true);
    setOrbState('listening');
    setOrbEnergy(0.68);

    try {
      const monitor = await startMicAudioMonitor((bands) => {
        setAudioBands(bands);
      });
      micMonitorRef.current = monitor;
    } catch (err) {
      setVoiceNote(formatMicError(err));
      stopMic();
      return;
    }

    const SpeechCtor = getSpeechRecognitionConstructor();
    if (SpeechCtor) {
      const prefix = draft.trim();
      const recognition = new SpeechCtor();
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.lang = sttLanguage === 'ta' ? 'ta-IN' : sttLanguage === 'en' ? 'en-US' : 'en-US';
      recognition.onresult = (event) => {
        const last = event.results[event.results.length - 1];
        const transcript = last?.[0]?.transcript;
        if (transcript) {
          setDraft(prefix ? `${prefix} ${transcript}` : transcript);
        }
      };
      recognition.onerror = () => {
        stopMic();
      };
      recognition.onend = () => {
        stopMic();
      };
      recognitionRef.current = recognition;
      try {
        recognition.start();
      } catch {
        stopMic();
      }
    } else {
      setVoiceNote(
        'Voice reaction active. For offline speech-to-text, install a model and whisper-cli in Settings → Voice.',
      );
    }
  };

  const handleSend = (): void => {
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
    if (isMicListening) {
      stopMic();
    }

    const activeAgent = agents.find((a) => a.id === activeAgentId);
    const resolvedForSend = resolveActiveProviderModel(activeAgent?.model ?? preferredModel);
    const hasStaged = stagedAttachments.length > 0;
    const hasImage = stagedAttachments.some((a) => a.kind === 'image');

    if (hasImage && resolvedForSend && !resolvedForSend.capabilities.vision) {
      void sendMessage(trimmed);
      return;
    }

    const needsConsent = Boolean(
      resolvedForSend &&
      !resolvedForSend.isLocal &&
      (!cloudConsentByProvider[resolvedForSend.providerId] || hasStaged),
    );

    if (useChatStore.getState().messages.length > 0) {
      useChatStore.setState({ activeThreadId: null, messages: [] });
    }

    if (needsConsent) {
      // Keep draft and stay on Home until the user confirms cloud consent
      void sendMessage(trimmed);
      return;
    }

    setDraft('');
    setActiveScreen('conversation');
    void sendMessage(trimmed);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.nativeEvent.isComposing) {
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      handleSend();
    }
  };

  const hasModels = providerModels.length > 0;
  const isLoadingModels = modelsStatus === 'loading' && !hasModels;
  const hasModelError = modelsStatus === 'error' || Boolean(modelsError);

  return (
    <section className="v2-start" aria-label="Home">
      <div className="v2-start__center">
        <div className="v2-start__orb-wrap">
          <DotSphere
            size={128}
            state={orbState}
            energy={orbEnergy}
            audioBands={audioBands}
            color={customOrbColor}
            reducedMotion={reducedMotionOverride}
          />
        </div>

        <div className="v2-start__greeting-block">
          <h1 className="v2-start__greeting">{greetingText}</h1>
          <p className="v2-start__subtitle">What would you like to do?</p>
        </div>

        {isLoadingModels ? (
          <StatusBanner variant="info" message="Checking connected models..." />
        ) : hasModelError ? (
          <StatusBanner
            variant="error"
            message={modelsError ?? 'Could not reach model providers.'}
            actionLabel="Retry"
            onAction={() => {
              void refreshAllModels();
            }}
          />
        ) : !hasModels ? (
          <StatusBanner
            variant="warning"
            message="Offline: No model connected yet."
            actionLabel="Connect a model"
            onAction={() => {
              setActiveScreen('models');
            }}
          />
        ) : null}

        {pendingCloudConsent && (
          <div
            className="v2-start__status v2-start__status--error"
            role="alertdialog"
            aria-label="Cloud consent"
          >
            <span className="v2-start__status-text">
              <AlertCircle size={14} strokeWidth={1.75} aria-hidden="true" />
              <span>
                Sending to <strong>{pendingCloudConsent.providerName}</strong> (Cloud): your chat,
                connected file contents, and saved memories may be sent to this provider.
              </span>
            </span>
            <div className="v2-start__status-actions">
              <button
                type="button"
                className="v2-start__status-btn"
                onClick={() => {
                  respondToCloudConsent(true);
                  setDraft('');
                  setActiveScreen('conversation');
                }}
              >
                Agree &amp; Send
              </button>
              <button
                type="button"
                className="v2-start__status-btn"
                onClick={() => {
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
              respondToAttachmentCloudConsent(true);
              setDraft('');
              setActiveScreen('conversation');
            }}
            onCancel={() => {
              respondToAttachmentCloudConsent(false);
            }}
          />
        )}

        <div
          className="v2-composer"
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
            ref={textareaRef}
            rows={2}
            className="v2-composer__textarea"
            placeholder="Ask anything"
            aria-label="Ask anything"
            value={draft}
            onChange={(event) => {
              const target = event.target;
              setDraft(target.value);
              target.style.height = 'auto';
              target.style.height = `${String(Math.min(target.scrollHeight, 160))}px`;
              if (!isMicListening) {
                setOrbEnergy(target.value.trim() ? 0.58 : 0.42);
              }
            }}
            onKeyDown={handleKeyDown}
          />

          {voiceNote && <div className="v2-composer__note">{voiceNote}</div>}

          <div className="v2-composer__footer">
            <div className="v2-composer__left">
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
                <Plus size={15} strokeWidth={1.75} aria-hidden="true" />
              </button>

              <SelectDropdown
                ariaLabel="Select agent"
                variant="pill"
                value={activeAgentId}
                options={agentOptions}
                onChange={(nextId) => {
                  setActiveAgent(nextId);
                }}
              />

              {hasModels ? (
                <SelectDropdown
                  ariaLabel="Select model"
                  variant="pill"
                  dotKind={activeModel?.isLocal ? 'local' : 'cloud'}
                  value={activeModelKey}
                  options={modelOptions}
                  onChange={(next) => {
                    setActiveModel(next);
                  }}
                />
              ) : (
                <button
                  type="button"
                  className="v2-composer__pill-btn"
                  onClick={() => {
                    setActiveScreen('models');
                  }}
                >
                  No model connected
                </button>
              )}

              {showDeepThinking && (
                <button
                  type="button"
                  aria-pressed={deepThinking}
                  aria-label="Deep thinking"
                  title="Deep thinking"
                  className={`v2-composer__pill-btn${deepThinking ? ' v2-composer__pill-btn--active' : ''}`}
                  onClick={toggleDeepThinking}
                >
                  <Brain size={14} strokeWidth={1.75} aria-hidden="true" />
                  <span>Thinking</span>
                </button>
              )}
            </div>

            <div className="v2-composer__right">
              <button
                type="button"
                className="v2-composer__icon-btn"
                aria-label="Stage mode"
                title="Stage mode"
                onClick={() => {
                  setStageModeOpen(true);
                }}
              >
                <AudioLines size={16} strokeWidth={1.75} aria-hidden="true" />
              </button>

              <button
                type="button"
                aria-label={isMicListening ? 'Stop voice input' : 'Start voice input'}
                title={isMicListening ? 'Stop voice input' : 'Voice input'}
                disabled={isStreaming}
                className={`v2-composer__icon-btn${isMicListening ? ' v2-composer__icon-btn--active' : ''}`}
                onClick={() => {
                  void handleToggleMic();
                }}
              >
                {isMicListening ? (
                  <MicOff size={16} strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <Mic size={16} strokeWidth={1.75} aria-hidden="true" />
                )}
              </button>

              {isStreaming ? (
                <button
                  type="button"
                  className="v2-composer__send-btn"
                  aria-label="Stop generating"
                  onClick={stopStreaming}
                >
                  <Square size={14} strokeWidth={2} aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="button"
                  className="v2-composer__send-btn"
                  aria-label="Send message"
                  disabled={!draft.trim() || isSending || pendingCloudConsent !== null}
                  onClick={handleSend}
                >
                  <ArrowUp size={16} strokeWidth={2} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="v2-start__cards">
          {EXAMPLE_CARDS.map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.id}
                type="button"
                className="v2-start__card"
                onClick={() => {
                  setDraft(card.prompt);
                  textareaRef.current?.focus();
                }}
              >
                <div className="v2-start__card-head">
                  <Icon size={15} strokeWidth={1.75} aria-hidden="true" />
                  <span className="v2-start__card-title">{card.title}</span>
                </div>
                <p className="v2-start__card-desc">{card.description}</p>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}

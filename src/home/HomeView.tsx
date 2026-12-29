import {
  AlertCircle,
  ArrowUp,
  Brain,
  Cpu,
  FileText,
  ListTodo,
  Loader2,
  Mail,
  Mic,
  MicOff,
  Paperclip,
  Plus,
  Quote,
  Search,
  SlidersHorizontal,
  Sparkles,
  Square,
  Unlink,
} from 'lucide-react';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from 'react';
import {
  getVoiceCapabilities,
  startMicAudioMonitor,
  type MicAudioMonitorHandle,
} from '../adapters';
import {
  resolveActiveProviderModel,
  supportsThinkToggle,
  useChatStore,
} from '../chat';
import { useOrbStore } from '../orb';
import { useRegistryStore } from '../registry';
import { useAppStore } from '../store';
import { SelectDropdown } from '../ui';
import { getTimeGreeting } from './greeting';
import './HomeView.css';

interface ExampleCardConfig {
  readonly id: string;
  readonly text: string;
  readonly icon: typeof ListTodo;
}

const EXAMPLE_CARDS: readonly ExampleCardConfig[] = [
  {
    id: 'todo',
    text: 'Write a to-do list for a personal project',
    icon: ListTodo,
  },
  {
    id: 'email',
    text: 'Draft a polite reply to a job offer',
    icon: Mail,
  },
  {
    id: 'summary',
    text: 'Summarize pasted text in one paragraph',
    icon: FileText,
  },
  {
    id: 'ai',
    text: 'Explain how AI models work',
    icon: Cpu,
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

  const userName = useAppStore((s) => s.userName);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const setSearchChatsOpen = useAppStore((s) => s.setSearchChatsOpen);
  const requestDrawer = useAppStore((s) => s.requestDrawer);

  const providerModels = useRegistryStore((s) => s.providerModels);
  const modelsStatus = useRegistryStore((s) => s.modelsStatus);
  const modelsError = useRegistryStore((s) => s.modelsError);
  const refreshAllModels = useRegistryStore((s) => s.refreshAllModels);

  const preferredModel = useChatStore((s) => s.activeModel);
  const setActiveModel = useChatStore((s) => s.setActiveModel);
  const deepThinking = useChatStore((s) => s.deepThinking);
  const toggleDeepThinking = useChatStore((s) => s.toggleDeepThinking);
  const isStreaming = useChatStore((s) => s.isStreaming);
  const sendMessage = useChatStore((s) => s.sendMessage);
  const stopStreaming = useChatStore((s) => s.stopStreaming);
  const startNewChat = useChatStore((s) => s.startNewChat);

  const setOrbState = useOrbStore((s) => s.setState);
  const setOrbEnergy = useOrbStore((s) => s.setEnergy);
  const setAudioBands = useOrbStore((s) => s.setAudioBands);

  const activeModel = useMemo(
    () => resolveActiveProviderModel(preferredModel),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [providerModels, preferredModel],
  );

  const modelOptions = useMemo(
    () =>
      providerModels.map((model) => ({
        value: `${model.providerId}::${model.id}`,
        label: model.name,
        dot: model.isLocal ? 'local' : 'cloud',
      })),
    [providerModels],
  );

  const activeModelKey = activeModel ? `${activeModel.providerId}::${activeModel.id}` : '';
  const showDeepThinking = supportsThinkToggle(activeModel);
  const greetingText = useMemo(() => {
    const base = getTimeGreeting();
    const cleanName = userName.trim();
    return cleanName ? `${base}, ${cleanName}` : base;
  }, [userName]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
      micMonitorRef.current?.stop();
    };
  }, []);

  const stopMic = (): void => {
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    micMonitorRef.current?.stop();
    micMonitorRef.current = null;
    setIsMicListening(false);
    setAudioBands({ low: 0, mid: 0, high: 0 });
    setOrbState('idle');
    setOrbEnergy(0.42);
  };

  const handleToggleMic = async (): Promise<void> => {
    if (isMicListening) {
      stopMic();
      return;
    }

    const voiceCaps = getVoiceCapabilities();
    if (!voiceCaps.hasMicAnalyser && !voiceCaps.hasSpeechRecognition) {
      setVoiceNote('Microphone input is not available in this environment.');
      return;
    }

    setVoiceNote(null);
    setIsMicListening(true);
    setOrbState('listening');
    setOrbEnergy(0.68);

    try {
      const monitor = await startMicAudioMonitor((bands) => {
        setAudioBands(bands);
      });
      micMonitorRef.current = monitor;
    } catch {
      // Fallback gracefully if mic analyzer fails
    }

    const SpeechCtor = getSpeechRecognitionConstructor();
    if (SpeechCtor) {
      const recognition = new SpeechCtor();
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.lang = 'en-US';
      recognition.onresult = (event) => {
        const last = event.results[event.results.length - 1];
        const transcript = last?.[0]?.transcript;
        if (transcript) {
          setDraft(transcript);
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
      setVoiceNote('Voice reaction active (speech-to-text unavailable here).');
    }
  };

  const handleSend = (): void => {
    const trimmed = draft.trim();
    if (!trimmed || isStreaming) {
      return;
    }
    if (isMicListening) {
      stopMic();
    }
    setDraft('');
    setActiveView('chat');
    void sendMessage(trimmed);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      handleSend();
    }
  };

  const handleNewChat = (): void => {
    void startNewChat().then(() => {
      setActiveView('home');
      textareaRef.current?.focus();
    });
  };

  const hasModels = providerModels.length > 0;
  const isLoadingModels = modelsStatus === 'loading' && !hasModels;
  const hasModelError = modelsStatus === 'error' || Boolean(modelsError);

  return (
    <section className="home-view" aria-label="Home">
      <header className="home-view__topbar">
        <div className="home-view__model-picker">
          {hasModels ? (
            <SelectDropdown
              ariaLabel="Select model"
              value={activeModelKey}
              options={modelOptions}
              variant="pill"
              onChange={(next) => {
                setActiveModel(next);
              }}
            />
          ) : (
            <button
              type="button"
              className="home-view__top-btn"
              onClick={() => {
                requestDrawer('models');
              }}
            >
              {isLoadingModels ? 'Checking models...' : 'No model connected'}
            </button>
          )}
        </div>

        <div className="home-view__top-actions">
          <button
            type="button"
            className="home-view__top-btn"
            aria-label="Search chats"
            title="Search chats (Ctrl+K)"
            onClick={() => {
              setSearchChatsOpen(true);
            }}
          >
            <Search size={15} strokeWidth={1.75} aria-hidden="true" />
            <span>Search chats</span>
          </button>
          <button
            type="button"
            className="home-view__top-btn home-view__top-btn--primary"
            aria-label="New chat"
            title="New chat (Ctrl+N)"
            onClick={handleNewChat}
          >
            <Plus size={15} strokeWidth={1.75} aria-hidden="true" />
            <span>New chat</span>
          </button>
        </div>
      </header>

      <div className="home-view__center">
        <div className="home-view__orb-slot" aria-hidden="true" />

        <div className="home-view__greeting-block">
          <h1 className="home-view__greeting">{greetingText}</h1>
          <p className="home-view__subtitle">
            What&apos;s on <span className="home-view__subtitle-accent">your mind?</span>
          </p>
        </div>

        {(hasModelError || (!hasModels && !isLoadingModels) || isLoadingModels) && (
          <div
            className={`home-view__status-banner${hasModelError ? ' home-view__status-banner--error' : ''}`}
            role="status"
          >
            {isLoadingModels ? (
              <span className="home-view__status-text">
                <Loader2 size={14} strokeWidth={1.75} aria-hidden="true" />
                <span>Checking connected models...</span>
              </span>
            ) : hasModelError ? (
              <>
                <span className="home-view__status-text">
                  <AlertCircle size={14} strokeWidth={1.75} aria-hidden="true" />
                  <span>Error: {modelsError ?? 'Could not reach model providers.'}</span>
                </span>
                <div className="home-view__status-actions">
                  <button
                    type="button"
                    className="home-view__status-btn"
                    onClick={() => {
                      void refreshAllModels();
                    }}
                  >
                    Retry
                  </button>
                  <button
                    type="button"
                    className="home-view__status-btn"
                    onClick={() => {
                      requestDrawer('models');
                    }}
                  >
                    Open Models
                  </button>
                </div>
              </>
            ) : (
              <>
                <span className="home-view__status-text">
                  <Unlink size={14} strokeWidth={1.75} aria-hidden="true" />
                  <span>Offline: No model connected yet. Connect a local server or cloud key.</span>
                </span>
                <button
                  type="button"
                  className="home-view__status-btn"
                  onClick={() => {
                    requestDrawer('models');
                  }}
                >
                  Connect a model
                </button>
              </>
            )}
          </div>
        )}

        <div className="home-composer">
          <div className="home-composer__input-wrap">
            <Sparkles
              size={16}
              strokeWidth={1.75}
              className="home-composer__sparkle"
              aria-hidden="true"
            />
            <textarea
              ref={textareaRef}
              rows={2}
              className="home-composer__textarea"
              placeholder="Ask AI a question or make a request..."
              aria-label="Ask AI a question or make a request"
              value={draft}
              onChange={(event) => {
                setDraft(event.target.value);
                if (!isMicListening) {
                  setOrbEnergy(event.target.value.trim() ? 0.56 : 0.42);
                }
              }}
              onKeyDown={handleKeyDown}
            />
          </div>

          {voiceNote && <div className="home-composer__note">{voiceNote}</div>}

          <div className="home-composer__footer">
            <div className="home-composer__left-tools">
              <button
                type="button"
                className="home-composer__chip"
                disabled
                title="Coming soon"
                aria-label="Attach (Coming soon)"
              >
                <Paperclip size={14} strokeWidth={1.75} aria-hidden="true" />
                <span>Attach</span>
              </button>

              <button
                type="button"
                className="home-composer__chip"
                disabled
                title="Coming soon"
                aria-label="Writing style (Coming soon)"
              >
                <SlidersHorizontal size={14} strokeWidth={1.75} aria-hidden="true" />
                <span>Writing style</span>
              </button>

              {showDeepThinking && (
                <button
                  type="button"
                  aria-pressed={deepThinking}
                  aria-label="Deep thinking"
                  className={`home-composer__chip home-composer__chip--interactive${deepThinking ? ' home-composer__chip--active' : ''}`}
                  onClick={toggleDeepThinking}
                >
                  <Brain size={14} strokeWidth={1.75} aria-hidden="true" />
                  <span>Deep thinking</span>
                </button>
              )}
            </div>

            <div className="home-composer__right-tools">
              <button
                type="button"
                className="home-composer__chip"
                disabled
                title="Coming soon"
                aria-label="Citation (Coming soon)"
              >
                <Quote size={14} strokeWidth={1.75} aria-hidden="true" />
                <span>Citation</span>
              </button>

              <button
                type="button"
                aria-label={isMicListening ? 'Stop voice input' : 'Start voice input'}
                title={isMicListening ? 'Stop voice input' : 'Voice input'}
                className={`home-composer__icon-btn${isMicListening ? ' home-composer__icon-btn--active' : ''}`}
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
                  className="home-composer__send-btn"
                  aria-label="Stop generating"
                  onClick={stopStreaming}
                >
                  <Square size={14} strokeWidth={2} aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="button"
                  className="home-composer__send-btn"
                  aria-label="Send message"
                  disabled={!draft.trim()}
                  onClick={handleSend}
                >
                  <ArrowUp size={16} strokeWidth={2} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="home-examples">
          <span className="home-examples__label">Get started with an example below</span>
          <div className="home-examples__grid">
            {EXAMPLE_CARDS.map((card) => {
              const Icon = card.icon;
              return (
                <button
                  key={card.id}
                  type="button"
                  className="home-examples__card"
                  onClick={() => {
                    setDraft(card.text);
                    textareaRef.current?.focus();
                  }}
                >
                  <span className="home-examples__text">{card.text}</span>
                  <Icon
                    size={16}
                    strokeWidth={1.75}
                    className="home-examples__icon"
                    aria-hidden="true"
                  />
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}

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
  getVoiceCapabilities,
  speakReplyText,
  startMicAudioMonitor,
  stopSpeakingReply,
  type MicAudioMonitorHandle,
} from '../adapters';
import { useOrbStore } from '../orb';
import { useRegistryStore } from '../registry';
import { useAppStore } from '../store';
import { SelectDropdown } from '../ui';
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
  'Summarize what Studio AI can do',
  'Explain curl noise in 3 bullet points',
  'Check my Studio AI status',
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

export function ChatPanel(): ReactElement {
  const [draft, setDraft] = useState('');
  const [isMicListening, setIsMicListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);
  const [fadeTop, setFadeTop] = useState(false);
  const [fadeBottom, setFadeBottom] = useState(false);
  const [confirmClearChat, setConfirmClearChat] = useState(false);
  const [dismissLegacyBanner, setDismissLegacyBanner] = useState(false);

  const messagesListRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const micMonitorRef = useRef<MicAudioMonitorHandle | null>(null);

  const isSheetOpen = useAppStore((state) => state.isSheetOpen);
  const toggleSheet = useAppStore((state) => state.toggleSheet);

  const providerModels = useRegistryStore((state) => state.providerModels);
  const threads = useChatStore((state) => state.threads);
  const activeThreadId = useChatStore((state) => state.activeThreadId);
  const initializeChatStore = useChatStore((state) => state.initializeChatStore);
  const selectThread = useChatStore((state) => state.selectThread);
  const createThread = useChatStore((state) => state.createThread);
  const messages = useChatStore((state) => state.messages);
  const preferredModel = useChatStore((state) => state.activeModel);
  const deepThinking = useChatStore((state) => state.deepThinking);
  const toggleDeepThinking = useChatStore((state) => state.toggleDeepThinking);
  const isStreaming = useChatStore((state) => state.isStreaming);
  const isSlowLoading = useChatStore((state) => state.isSlowLoading);
  const pendingApproval = useChatStore((state) => state.pendingApproval);
  const pendingCloudConsent = useChatStore((state) => state.pendingCloudConsent);
  const sendMessage = useChatStore((state) => state.sendMessage);
  const stopStreaming = useChatStore((state) => state.stopStreaming);
  const retryLast = useChatStore((state) => state.retryLast);
  const clearHistory = useChatStore((state) => state.clearHistory);
  const respondToApproval = useChatStore((state) => state.respondToApproval);
  const respondToCloudConsent = useChatStore((state) => state.respondToCloudConsent);

  const setOrbState = useOrbStore((state) => state.setState);
  const setOrbEnergy = useOrbStore((state) => state.setEnergy);
  const setAudioBands = useOrbStore((state) => state.setAudioBands);

  const activeModel = useMemo(
    () => resolveActiveProviderModel(preferredModel),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [providerModels, preferredModel],
  );

  const showThinkToggle = useMemo(() => supportsThinkToggle(activeModel), [activeModel]);
  const showLegacyBanner = useMemo(
    () => !dismissLegacyBanner && hasLegacyLeakedHistory(messages),
    [dismissLegacyBanner, messages],
  );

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
    void initializeChatStore();
    return () => {
      recognitionRef.current?.stop();
      micMonitorRef.current?.stop();
      stopSpeakingReply();
    };
  }, [initializeChatStore]);

  const adjustInputHeight = (el: HTMLTextAreaElement | null): void => {
    if (!el) {
      return;
    }
    el.style.height = 'auto';
    el.style.height = `${String(Math.min(el.scrollHeight, 136))}px`;
  };

  const handleSubmit = (): void => {
    const trimmed = draft.trim();
    if (!trimmed || isStreaming) {
      return;
    }
    setDraft('');
    if (inputRef.current) {
      inputRef.current.style.height = 'auto';
    }
    setShowJumpToLatest(false);
    void sendMessage(trimmed);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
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

  const stopMic = (): void => {
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    micMonitorRef.current?.stop();
    micMonitorRef.current = null;
    setIsMicListening(false);
    setVoiceNote(null);
    if (!isStreaming) {
      setOrbState('idle');
    }
  };

  const handleMicClick = async (): Promise<void> => {
    if (isMicListening) {
      stopMic();
      return;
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
        recognition.lang = 'en-US';
        recognition.onresult = (event) => {
          const firstResult = event.results[0]?.[0]?.transcript ?? '';
          if (firstResult) {
            setDraft((prev) => (prev ? `${prev} ${firstResult}` : firstResult));
          }
        };
        recognition.onerror = () => {
          setVoiceNote(
            'Live mic audio is active, but speech-to-text is unavailable in this WebView.',
          );
        };
        recognition.onend = () => {
          recognitionRef.current = null;
        };
        recognitionRef.current = recognition;
        recognition.start();
      } else {
        setVoiceNote(
          'Live mic audio is driving the orb. Offline speech-to-text requires a native STT engine.',
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Microphone access denied.';
      setVoiceNote(msg);
      stopMic();
    }
  };

  const handleSpeakMessage = (msgId: string, content: string): void => {
    if (speakingMsgId === msgId) {
      stopSpeakingReply();
      setSpeakingMsgId(null);
      if (!isStreaming) {
        setOrbState('idle');
      }
      return;
    }

    const started = speakReplyText(content, {
      onStart: () => {
        setSpeakingMsgId(msgId);
        setOrbState('speaking');
      },
      onEnd: () => {
        setSpeakingMsgId(null);
        if (!isStreaming) {
          setOrbState('idle');
        }
      },
      onError: () => {
        setSpeakingMsgId(null);
        if (!isStreaming) {
          setOrbState('idle');
        }
      },
    });

    if (!started) {
      setVoiceNote('Text-to-speech is not available in this WebView.');
    }
  };

  const messageListClasses = [
    'chat-panel__messages',
    fadeTop ? 'chat-panel__messages--fade-top' : '',
    fadeBottom ? 'chat-panel__messages--fade-bottom' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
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
        <div className="chat-panel__header-left">
          <h2 className="chat-panel__title">Chat</h2>
          {threads.length > 0 && activeThreadId && (
            <div style={{ width: '130px' }}>
              <SelectDropdown
                ariaLabel="Chat thread"
                value={activeThreadId}
                options={threads.map((t) => ({ value: t.id, label: t.title }))}
                onChange={(nextId) => {
                  void selectThread(nextId);
                }}
              />
            </div>
          )}
          <span
            className="chat-panel__model-pill"
            title={
              activeModel
                ? `${activeModel.name} (${activeModel.isLocal ? 'Local' : 'Cloud'})`
                : 'No model connected'
            }
          >
            {activeModel
              ? `${activeModel.name} · ${activeModel.isLocal ? 'Local' : 'Cloud'}`
              : 'No model'}
          </span>
        </div>

        <div className="chat-step__actions">
          <button
            type="button"
            className="chat-panel__clear-btn"
            disabled={isStreaming}
            title="New chat thread"
            aria-label="New chat thread"
            onClick={() => {
              void createThread();
            }}
          >
            +
          </button>
          {confirmClearChat ? (
            <div className="chat-step__actions">
              <button
                type="button"
                className="chat-panel__clear-btn"
                title="Confirm clear chat history"
                aria-label="Confirm clear chat history"
                onClick={() => {
                  clearHistory();
                  setConfirmClearChat(false);
                }}
              >
                Confirm
              </button>
              <button
                type="button"
                className="chat-panel__clear-btn"
                title="Cancel clear chat history"
                aria-label="Cancel clear chat history"
                onClick={() => {
                  setConfirmClearChat(false);
                }}
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="chat-panel__clear-btn"
              disabled={messages.length === 0 || isStreaming}
              title="Clear saved chat history"
              aria-label="Clear chat history"
              onClick={() => {
                setConfirmClearChat(true);
              }}
            >
              Clear
            </button>
          )}
        </div>
      </header>

      {showLegacyBanner && (
        <div className="chat-panel__legacy-banner" role="status">
          <span>Older saved replies may include leaked reasoning.</span>
          <div className="chat-step__actions">
            <button
              type="button"
              className="chat-msg__retry"
              onClick={() => {
                clearHistory();
              }}
            >
              Clear old chat
            </button>
            <button
              type="button"
              className="chat-step__deny"
              onClick={() => {
                setDismissLegacyBanner(true);
              }}
            >
              Dismiss
            </button>
          </div>
        </div>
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
                respondToCloudConsent(true);
              }}
            >
              Agree & Send
            </button>
            <button
              type="button"
              className="chat-step__deny"
              onClick={() => {
                respondToCloudConsent(false);
              }}
            >
              Cancel
            </button>
          </div>
        </div>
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
              <h3 className="chat-panel__welcome-title">Welcome to Studio AI</h3>
              <p className="chat-panel__welcome-body">
                {activeModel
                  ? `Connected to ${activeModel.name} (${activeModel.isLocal ? 'Local' : 'Cloud'}). Ask anything or try a quick prompt:`
                  : 'Open the Models dock below to connect a local or cloud model, or try a prompt:'}
              </p>
              <div className="chat-panel__examples">
                {EXAMPLE_TASKS.map((task) => (
                  <button
                    key={task}
                    type="button"
                    className="chat-panel__example"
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
            messages.map((msg) => (
              <article
                key={msg.id}
                className={`chat-msg chat-msg--${msg.role}${msg.status === 'error' ? ' chat-msg--error' : ''}`}
              >
                {(() => {
                  const display =
                    msg.role === 'assistant'
                      ? stripInlineThinkTags(msg.content)
                      : { content: msg.content, inlineThinking: '' };
                  const combinedThinking = [msg.thinking ?? '', display.inlineThinking]
                    .filter((part) => part.length > 0)
                    .join('\n\n');

                  return (
                    <>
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
                          {msg.steps.map((step) => (
                            <div key={step.id} className="chat-step">
                              <div className="chat-step__row">
                                <span>{step.description}</span>
                                <span className="chat-step__status">{step.status}</span>
                              </div>
                              {pendingApproval?.stepId === step.id && (
                                <div className="chat-step__actions">
                                  <button
                                    type="button"
                                    className="chat-step__approve"
                                    onClick={() => {
                                      respondToApproval(true);
                                    }}
                                  >
                                    Approve
                                  </button>
                                  <button
                                    type="button"
                                    className="chat-step__deny"
                                    onClick={() => {
                                      respondToApproval(false);
                                    }}
                                  >
                                    Deny
                                  </button>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      {msg.status === 'streaming' &&
                      display.content.length === 0 &&
                      combinedThinking.length === 0 ? (
                        <span className="chat-msg__thinking">
                          {isSlowLoading ? 'Model is loading or thinking...' : 'Thinking...'}
                        </span>
                      ) : display.content.length > 0 ? (
                        msg.role === 'assistant' ? (
                          <MarkdownContent content={display.content} />
                        ) : (
                          <div>{display.content}</div>
                        )
                      ) : null}
                    </>
                  );
                })()}

                {msg.role === 'assistant' &&
                  msg.status === 'complete' &&
                  msg.content.length > 0 &&
                  voiceCaps.hasSpeechSynthesis && (
                    <div className="chat-msg__footer">
                      <button
                        type="button"
                        className="chat-msg__retry"
                        title={speakingMsgId === msg.id ? 'Stop speaking' : 'Read reply aloud'}
                        onClick={() => {
                          handleSpeakMessage(msg.id, msg.content);
                        }}
                      >
                        {speakingMsgId === msg.id ? 'Stop voice' : 'Speak'}
                      </button>
                    </div>
                  )}

                {(msg.status === 'error' || msg.status === 'stopped') && (
                  <div className="chat-msg__footer">
                    <span>{msg.status === 'error' ? 'Error' : 'Stopped'}</span>
                    <button
                      type="button"
                      className="chat-msg__retry"
                      title="Retry last prompt"
                      onClick={() => {
                        void retryLast();
                      }}
                    >
                      Retry
                    </button>
                  </div>
                )}
              </article>
            ))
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

      <div className="chat-panel__composer">
        <textarea
          ref={inputRef}
          rows={1}
          className="chat-panel__input"
          value={draft}
          placeholder="Message Studio AI..."
          aria-label="Chat message input"
          onChange={(event) => {
            handleInputChange(event.target.value, event.currentTarget);
          }}
          onKeyDown={handleKeyDown}
        />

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
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.8 10.6c.7.6 1.2 1.4 1.3 2.4h5c.1-1 .6-1.8 1.3-2.4A6 6 0 0 0 12 3Z"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        )}

        <button
          type="button"
          className={`chat-panel__icon-btn${isMicListening ? ' chat-panel__icon-btn--listening' : ''}`}
          disabled={!voiceCaps.hasMicAnalyser || isStreaming}
          title={
            voiceCaps.hasMicAnalyser
              ? isMicListening
                ? 'Stop microphone'
                : 'Live microphone input'
              : 'Microphone unavailable in this WebView'
          }
          aria-label={
            voiceCaps.hasMicAnalyser
              ? isMicListening
                ? 'Stop microphone'
                : 'Voice input'
              : 'Microphone unavailable'
          }
          onClick={() => {
            void handleMicClick();
          }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <rect
              x="9"
              y="3"
              width="6"
              height="11"
              rx="3"
              stroke="currentColor"
              strokeWidth="1.75"
            />
            <path
              d="M5 11a7 7 0 0 0 14 0M12 18v3M9 21h6"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
            />
          </svg>
        </button>

        {isStreaming ? (
          <button
            type="button"
            className="chat-panel__icon-btn chat-panel__icon-btn--stop"
            title="Stop generating"
            aria-label="Stop generating"
            onClick={stopStreaming}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <rect x="6" y="6" width="12" height="12" rx="2.5" />
            </svg>
          </button>
        ) : (
          <button
            type="button"
            className="chat-panel__icon-btn chat-panel__icon-btn--primary"
            disabled={draft.trim().length === 0}
            title="Send message (Enter)"
            aria-label="Send message"
            onClick={handleSubmit}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M12 19V5M5 12l7-7 7 7"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        )}
      </div>
    </aside>
  );
}

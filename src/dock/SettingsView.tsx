import { Moon, Sun } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import {
  attachmentGcOrphans,
  attachmentStorageStats,
  cancelSttModelDownload,
  deleteSttModel,
  downloadSttModel,
  formatAttachmentSize,
  listSttModels,
  listWindowsVoices,
  listenSttDownloadProgress,
  speakReplyText,
  stopSpeakingReply,
  type AttachmentStorageStats,
  type SttDownloadProgressEvent,
  type SttLanguage,
  type SttModelsStatus,
  type WindowsVoiceList,
} from '../adapters';
import { resolveActiveProviderModel, useChatStore } from '../chat';
import { useOrbStore } from '../orb';
import { useAgentStore, useRegistryStore } from '../registry';
import { useAppStore } from '../store';
import { SavedNotice, StatusBanner, pushToast, useSavedNotice } from '../ui';
import './SettingsView.css';

interface OrbSwatch {
  readonly id: string;
  readonly label: string;
  readonly token: string | null;
  readonly swatchClass: string;
}

const ORB_SWATCHES: readonly OrbSwatch[] = [
  { id: 'default', label: 'Default neutral', token: null, swatchClass: 'v2-orb-swatch--default' },
  {
    id: 'warm-graphite',
    label: 'Warm graphite',
    token: '--palette-400',
    swatchClass: 'v2-orb-swatch--graphite',
  },
  {
    id: 'slate-charcoal',
    label: 'Slate charcoal',
    token: '--palette-500',
    swatchClass: 'v2-orb-swatch--charcoal',
  },
  {
    id: 'obsidian',
    label: 'Obsidian',
    token: '--palette-900',
    swatchClass: 'v2-orb-swatch--obsidian',
  },
] as const;

function readCssTokenValue(tokenName: string): string {
  if (typeof window === 'undefined') {
    return '';
  }
  return window.getComputedStyle(document.documentElement).getPropertyValue(tokenName).trim();
}

export function SettingsView(): ReactElement {
  const [confirmClearChat, setConfirmClearChat] = useState(false);
  const [clearError, setClearError] = useState<string | null>(null);
  const [attStats, setAttStats] = useState<AttachmentStorageStats | null>(null);
  const [voiceList, setVoiceList] = useState<WindowsVoiceList | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [isTestingVoice, setIsTestingVoice] = useState(false);
  const [sttStatus, setSttStatus] = useState<SttModelsStatus | null>(null);
  const [sttError, setSttError] = useState<string | null>(null);
  const [downloadingModelId, setDownloadingModelId] = useState<string | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<
    Record<string, SttDownloadProgressEvent>
  >({});

  const ttsVoiceId = useAppStore((s) => s.ttsVoiceId);
  const setTtsVoiceId = useAppStore((s) => s.setTtsVoiceId);
  const sttLanguage = useAppStore((s) => s.sttLanguage);
  const setSttLanguage = useAppStore((s) => s.setSttLanguage);
  const sttModelId = useAppStore((s) => s.sttModelId);
  const setSttModelId = useAppStore((s) => s.setSttModelId);
  const setOrbState = useOrbStore((s) => s.setState);
  const setAudioBands = useOrbStore((s) => s.setAudioBands);

  useEffect(() => {
    void attachmentStorageStats()
      .then((s) => {
        setAttStats(s);
      })
      .catch(() => undefined);
    void listWindowsVoices()
      .then((vl) => {
        setVoiceList(vl);
      })
      .catch(() => undefined);
    void listSttModels()
      .then((st) => {
        setSttStatus(st);
      })
      .catch(() => undefined);

    let unlisten: (() => void) | null = null;
    void listenSttDownloadProgress((ev) => {
      setDownloadProgress((prev) => ({ ...prev, [ev.modelId]: ev }));
    })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => undefined);

    return () => {
      if (unlisten) {
        unlisten();
      }
    };
  }, []);

  const theme = useAppStore((s) => s.theme);
  const setTheme = useAppStore((s) => s.setTheme);
  const developerMode = useAppStore((s) => s.developerMode);
  const toggleDeveloperMode = useAppStore((s) => s.toggleDeveloperMode);
  const easyReadingFont = useAppStore((s) => s.easyReadingFont);
  const toggleEasyReadingFont = useAppStore((s) => s.toggleEasyReadingFont);
  const resetOnboarding = useAppStore((s) => s.resetOnboarding);
  const userName = useAppStore((s) => s.userName);
  const setUserName = useAppStore((s) => s.setUserName);
  const browserMaxSteps = useAppStore((s) => s.browserMaxSteps);
  const setBrowserMaxSteps = useAppStore((s) => s.setBrowserMaxSteps);

  const [nameDraft, setNameDraft] = useState(userName);
  const { savedVisible, triggerSaved, clearSaved } = useSavedNotice();

  useEffect(() => {
    setNameDraft(userName);
  }, [userName]);

  const providerModels = useRegistryStore((s) => s.providerModels);
  const activeAgent = useAgentStore((s) => s.getActiveAgent());
  const preferredModel = useChatStore((s) => s.activeModel);
  const isStreaming = useChatStore((s) => s.isStreaming);
  const clearAllHistory = useChatStore((s) => s.clearAllHistory);
  const orbState = useOrbStore((s) => s.state);
  const reducedMotionOverride = useOrbStore((s) => s.reducedMotionOverride);
  const setReducedMotionOverride = useOrbStore((s) => s.setReducedMotionOverride);
  const customOrbColor = useOrbStore((s) => s.customOrbColor);
  const setCustomOrbColor = useOrbStore((s) => s.setCustomOrbColor);

  const activeModel = useMemo(
    () => resolveActiveProviderModel(activeAgent.model ?? preferredModel),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [providerModels, preferredModel, activeAgent.model],
  );

  const statusPillText = useMemo(() => {
    if (isStreaming) {
      if (orbState === 'speaking') {
        return 'Replying...';
      }
      if (orbState === 'acting') {
        return 'Running tool...';
      }
      return 'Thinking...';
    }
    if (activeModel) {
      return `${activeModel.name} · ${activeModel.isLocal ? 'Local' : 'Cloud'}`;
    }
    return 'No model connected';
  }, [activeModel, isStreaming, orbState]);

  const activeSwatch = useMemo(() => {
    if (!customOrbColor) {
      return ORB_SWATCHES[0] ?? null;
    }
    const lower = customOrbColor.toLowerCase();
    return (
      ORB_SWATCHES.find((s) => {
        if (!s.token) {
          return false;
        }
        if (lower === `var(${s.token})`) {
          return true;
        }
        const resolved = readCssTokenValue(s.token).toLowerCase();
        return resolved.length > 0 && resolved === lower;
      }) ?? null
    );
  }, [customOrbColor]);

  const orbColorLabel = activeSwatch
    ? activeSwatch.label
    : customOrbColor
      ? `Custom (${customOrbColor})`
      : 'Default neutral';

  const handleSaveName = (): void => {
    const trimmed = nameDraft.trim();
    if (!trimmed) {
      return;
    }
    setUserName(trimmed);
    triggerSaved();
  };

  const handleClearName = (): void => {
    setNameDraft('');
    setUserName('');
    clearSaved();
    pushToast({ variant: 'success', message: 'Local name removed' });
  };

  const handleSelectSwatch = (swatch: OrbSwatch): void => {
    if (!swatch.token) {
      setCustomOrbColor(null);
      return;
    }
    const resolved = readCssTokenValue(swatch.token);
    setCustomOrbColor(resolved || `var(${swatch.token})`);
  };

  return (
    <section className="v2-settings-page" aria-label="Settings">
      <div className="v2-settings-page__inner">
        <header className="v2-settings-page__header">
          <div className="v2-settings-page__heading">
            <h1 className="v2-settings-page__title">Settings</h1>
            <p className="v2-settings-page__subtitle">
              Manage local identity, appearance, accessibility, and workspace controls.
            </p>
          </div>
        </header>

        {clearError && <StatusBanner variant="error" message={clearError} />}

        {/* Identity & Status */}
        <section className="v2-settings-section" aria-labelledby="section-identity">
          <h2 id="section-identity" className="v2-settings-section__label">
            Identity &amp; Status
          </h2>
          <div className="v2-settings-card">
            <div className="v2-settings-row v2-settings-row--inline">
              <div className="v2-settings-row__info">
                <span className="v2-settings-row__title">Status</span>
                <span className="v2-settings-row__desc">
                  Active local runtime and inference target
                </span>
              </div>
              <div className="v2-settings-status-pill">
                <span
                  className={`v2-settings-status-dot${activeModel ? '' : ' v2-settings-status-dot--offline'}`}
                  aria-hidden="true"
                />
                <span className="v2-settings-status-text">{statusPillText}</span>
              </div>
            </div>

            <div className="v2-settings-row">
              <div className="v2-settings-row__info">
                <label htmlFor="local-name-input" className="v2-settings-row__title">
                  Your Name (Local Only)
                </label>
                <p className="v2-settings-row__desc">
                  Stored only on this device for greetings. Never sent to any AI model.
                </p>
              </div>
              <div className="v2-settings-name-row">
                <input
                  id="local-name-input"
                  type="text"
                  className="v2-settings-input"
                  placeholder="Enter your name"
                  aria-label="Display name"
                  value={nameDraft}
                  onChange={(event) => {
                    setNameDraft(event.target.value);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      handleSaveName();
                    }
                  }}
                />
                <span className="ui-save-group">
                  <SavedNotice visible={savedVisible} />
                  <button
                    type="button"
                    className="v2-settings-btn v2-settings-btn--primary"
                    disabled={!nameDraft.trim()}
                    onClick={handleSaveName}
                  >
                    Save
                  </button>
                </span>
                <button
                  type="button"
                  className="v2-settings-btn v2-btn--danger-outline"
                  disabled={!userName && !nameDraft}
                  onClick={handleClearName}
                >
                  Remove
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Appearance & Accessibility */}
        <section className="v2-settings-section" aria-labelledby="section-appearance">
          <h2 id="section-appearance" className="v2-settings-section__label">
            Appearance &amp; Accessibility
          </h2>
          <div className="v2-settings-card">
            <div className="v2-settings-row v2-settings-row--inline">
              <div className="v2-settings-row__info">
                <span className="v2-settings-row__title">Appearance</span>
                <span className="v2-settings-row__desc">Switch between Dark and Light themes</span>
              </div>
              <div className="v2-theme-segmented" role="group" aria-label="Appearance theme">
                <button
                  type="button"
                  aria-pressed={theme === 'dark'}
                  aria-label="Switch to dark theme"
                  className={`v2-theme-segmented__btn${theme === 'dark' ? ' v2-theme-segmented__btn--active' : ''}`}
                  onClick={() => {
                    setTheme('dark');
                  }}
                >
                  <Moon size={14} strokeWidth={1.75} aria-hidden="true" />
                  <span>Dark</span>
                </button>
                <button
                  type="button"
                  aria-pressed={theme === 'light'}
                  aria-label="Switch to light theme"
                  className={`v2-theme-segmented__btn${theme === 'light' ? ' v2-theme-segmented__btn--active' : ''}`}
                  onClick={() => {
                    setTheme('light');
                  }}
                >
                  <Sun size={14} strokeWidth={1.75} aria-hidden="true" />
                  <span>Light</span>
                </button>
              </div>
            </div>

            <div className="v2-settings-row v2-settings-row--inline">
              <div className="v2-settings-row__info">
                <span className="v2-settings-row__title">Orb Color</span>
                <span className="v2-settings-row__desc">{orbColorLabel}</span>
              </div>
              <div className="v2-orb-swatches" role="radiogroup" aria-label="Orb Color">
                {ORB_SWATCHES.map((swatch) => {
                  const isSelected = activeSwatch?.id === swatch.id;
                  return (
                    <button
                      key={swatch.id}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      aria-label={swatch.label}
                      title={swatch.label}
                      className={`v2-orb-swatch ${swatch.swatchClass}${isSelected ? ' v2-orb-swatch--selected' : ''}`}
                      onClick={() => {
                        handleSelectSwatch(swatch);
                      }}
                    />
                  );
                })}
              </div>
            </div>

            <div className="v2-settings-row v2-settings-row--inline">
              <div className="v2-settings-row__info">
                <span id="easy-font-label" className="v2-settings-row__title">
                  Easy-reading font
                </span>
                <span className="v2-settings-row__desc">
                  Use Atkinson Hyperlegible for UI and reading
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={easyReadingFont}
                aria-labelledby="easy-font-label"
                className={`v2-setting-switch${easyReadingFont ? ' v2-setting-switch--on' : ''}`}
                onClick={() => {
                  toggleEasyReadingFont();
                }}
              >
                <span className="v2-setting-switch__thumb" aria-hidden="true" />
              </button>
            </div>

            <div className="v2-settings-row v2-settings-row--inline">
              <div className="v2-settings-row__info">
                <span id="reduced-motion-label" className="v2-settings-row__title">
                  Reduced Motion
                </span>
                <span className="v2-settings-row__desc">Minimize particle and UI transitions</span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={reducedMotionOverride === true}
                aria-labelledby="reduced-motion-label"
                className={`v2-setting-switch${reducedMotionOverride === true ? ' v2-setting-switch--on' : ''}`}
                onClick={() => {
                  const next = reducedMotionOverride !== true;
                  setReducedMotionOverride(next ? true : null);
                }}
              >
                <span className="v2-setting-switch__thumb" aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>

        {/* Voice (Windows Only) */}
        <section className="v2-settings-section" aria-labelledby="section-voice">
          <h2 id="section-voice" className="v2-settings-section__label">
            Voice (Windows Only)
          </h2>
          <div className="v2-settings-card">
            <div className="v2-settings-row v2-settings-row--inline">
              <div className="v2-settings-row__info">
                <label htmlFor="tts-voice-select" className="v2-settings-row__title">
                  Read-aloud voice
                </label>
                <span className="v2-settings-row__desc">
                  Uses installed Windows voices only (no Piper or external TTS downloads). Audio
                  levels drive the orb in real time.
                </span>
              </div>
              <div className="v2-settings-name-row">
                <select
                  id="tts-voice-select"
                  className="v2-settings-input"
                  value={ttsVoiceId ?? ''}
                  onChange={(event) => {
                    setTtsVoiceId(event.target.value || null);
                  }}
                >
                  <option value="">Auto (English OneCore / default)</option>
                  {(voiceList?.voices ?? []).map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} ({v.language}, {v.engine})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="v2-settings-btn"
                  onClick={() => {
                    if (isTestingVoice) {
                      stopSpeakingReply();
                      setIsTestingVoice(false);
                      setAudioBands({ low: 0, mid: 0, high: 0 });
                      setOrbState('idle');
                      return;
                    }
                    setVoiceError(null);
                    const ok = speakReplyText('Studio AI is using real Windows speech audio.', {
                      voiceId: ttsVoiceId,
                      onBands: setAudioBands,
                      onStart: () => {
                        setIsTestingVoice(true);
                        setOrbState('speaking');
                      },
                      onEnd: () => {
                        setIsTestingVoice(false);
                        setAudioBands({ low: 0, mid: 0, high: 0 });
                        setOrbState('idle');
                      },
                      onError: (msg) => {
                        setIsTestingVoice(false);
                        setAudioBands({ low: 0, mid: 0, high: 0 });
                        setOrbState('idle');
                        setVoiceError(msg ?? 'Voice playback failed.');
                      },
                    });
                    if (!ok) {
                      setVoiceError('Text-to-speech is not available in this environment.');
                    }
                  }}
                >
                  {isTestingVoice ? 'Stop' : 'Test voice'}
                </button>
              </div>
            </div>

            {voiceList && !voiceList.hasTamilVoice && voiceList.tamilNotice && (
              <div className="v2-settings-row">
                <StatusBanner variant="warning" message={voiceList.tamilNotice} />
              </div>
            )}

            {voiceError && (
              <div className="v2-settings-row">
                <StatusBanner variant="error" message={voiceError} />
              </div>
            )}

            <div className="v2-settings-row v2-settings-row--inline">
              <div className="v2-settings-row__info">
                <label htmlFor="stt-language-select" className="v2-settings-row__title">
                  Speech-to-text language
                </label>
                <span className="v2-settings-row__desc">
                  Choose Auto-detect, English, or Tamil for offline voice dictation.
                </span>
              </div>
              <select
                id="stt-language-select"
                className="v2-settings-input"
                style={{ maxWidth: 220 }}
                value={sttLanguage}
                onChange={(event) => {
                  setSttLanguage(event.target.value as SttLanguage);
                }}
              >
                <option value="auto">Auto-detect</option>
                <option value="en">English (en)</option>
                <option value="ta">Tamil (ta)</option>
              </select>
            </div>

            <div className="v2-settings-row">
              <div className="v2-settings-row__info">
                <span className="v2-settings-row__title">
                  Offline Speech-to-Text Models (whisper.cpp)
                </span>
                <p className="v2-settings-row__desc">
                  Multilingual MIT-licensed models downloaded on demand from Hugging Face and
                  verified with SHA-256 before saving. No audio leaves your device during
                  transcription.
                </p>
              </div>

              {sttStatus && !sttStatus.whisperCliAvailable && (
                <StatusBanner
                  variant="info"
                  message={
                    sttStatus.modelsDir
                      ? `whisper-cli binary not found. To enable offline transcription, place whisper-cli.exe (MIT-licensed whisper.cpp) in ${sttStatus.modelsDir}\\bin or add it to PATH.`
                      : 'Offline speech-to-text models require the desktop runtime (npm run tauri dev).'
                  }
                />
              )}

              {sttError && <StatusBanner variant="error" message={sttError} />}

              <div className="v2-stt-model-list">
                {(sttStatus?.models ?? []).map((model) => {
                  const isDownloading = downloadingModelId === model.id;
                  const progress = downloadProgress[model.id];
                  const isActive = sttModelId === model.id;
                  return (
                    <div key={model.id} className="v2-stt-model-card">
                      <div className="v2-stt-model-card__head">
                        <div className="v2-stt-model-card__meta">
                          <div className="v2-stt-model-card__title">
                            <span>{model.name}</span>
                            <span className="v2-stt-badge">
                              {formatAttachmentSize(model.sizeBytes)}
                            </span>
                            {model.recommendedForTamil && (
                              <span className="v2-stt-badge">Recommended for Tamil</span>
                            )}
                            {model.installed && <span className="v2-stt-badge">Installed</span>}
                            {isActive && model.installed && (
                              <span className="v2-stt-badge">Active</span>
                            )}
                          </div>
                          <span className="v2-settings-row__desc">{model.notes}</span>
                        </div>

                        <div className="v2-stt-model-card__actions">
                          {model.installed ? (
                            <>
                              {!isActive && (
                                <button
                                  type="button"
                                  className="v2-settings-btn v2-settings-btn--sm"
                                  onClick={() => {
                                    setSttModelId(model.id);
                                  }}
                                >
                                  Use model
                                </button>
                              )}
                              <button
                                type="button"
                                className="v2-settings-btn v2-settings-btn--sm v2-btn--danger-outline"
                                onClick={() => {
                                  setSttError(null);
                                  void deleteSttModel(model.id)
                                    .then(async () => {
                                      if (sttModelId === model.id) {
                                        setSttModelId(null);
                                      }
                                      const refreshed = await listSttModels().catch(() => null);
                                      if (refreshed) {
                                        setSttStatus(refreshed);
                                      }
                                      pushToast({
                                        variant: 'success',
                                        message: `Deleted ${model.name}`,
                                      });
                                    })
                                    .catch((err: unknown) => {
                                      setSttError(
                                        err instanceof Error
                                          ? err.message
                                          : 'Failed to delete model.',
                                      );
                                    });
                                }}
                              >
                                Delete
                              </button>
                            </>
                          ) : isDownloading ? (
                            <button
                              type="button"
                              className="v2-settings-btn v2-settings-btn--sm"
                              onClick={() => {
                                cancelSttModelDownload(model.id);
                              }}
                            >
                              Cancel
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="v2-settings-btn v2-settings-btn--sm v2-settings-btn--primary"
                              disabled={downloadingModelId !== null}
                              onClick={() => {
                                setSttError(null);
                                setDownloadingModelId(model.id);
                                void downloadSttModel(model.id)
                                  .then(async () => {
                                    if (!sttModelId) {
                                      setSttModelId(model.id);
                                    }
                                    const refreshed = await listSttModels().catch(() => null);
                                    if (refreshed) {
                                      setSttStatus(refreshed);
                                    }
                                    pushToast({
                                      variant: 'success',
                                      message: `Verified & installed ${model.name}`,
                                    });
                                  })
                                  .catch((err: unknown) => {
                                    setSttError(
                                      err instanceof Error ? err.message : 'Model download failed.',
                                    );
                                  })
                                  .finally(() => {
                                    setDownloadingModelId(null);
                                  });
                              }}
                            >
                              Download ({formatAttachmentSize(model.sizeBytes)})
                            </button>
                          )}
                        </div>
                      </div>

                      {isDownloading && (
                        <div className="v2-stt-progress">
                          <div className="v2-stt-progress__track">
                            <div
                              className="v2-stt-progress__fill"
                              style={{ width: `${String(progress?.percent ?? 0)}%` }}
                            />
                          </div>
                          <span className="v2-stt-progress__label">
                            {progress
                              ? `${formatAttachmentSize(progress.downloadedBytes)} / ${formatAttachmentSize(progress.totalBytes)} (${String(progress.percent)}%) — verifying SHA-256 on completion`
                              : 'Starting download...'}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* Developer */}
        <section className="v2-settings-section" aria-labelledby="section-developer">
          <h2 id="section-developer" className="v2-settings-section__label">
            Developer
          </h2>
          <div className="v2-settings-card">
            <div className="v2-settings-row v2-settings-row--inline">
              <div className="v2-settings-row__info">
                <span id="dev-mode-label" className="v2-settings-row__title">
                  Developer Mode (FPS)
                </span>
                <span className="v2-settings-row__desc">Show live orb FPS and state controls</span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={developerMode}
                aria-labelledby="dev-mode-label"
                className={`v2-setting-switch${developerMode ? ' v2-setting-switch--on' : ''}`}
                onClick={() => {
                  toggleDeveloperMode();
                }}
              >
                <span className="v2-setting-switch__thumb" aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>

        {/* Data & Setup */}
        <section className="v2-settings-section" aria-labelledby="section-data">
          <h2 id="section-data" className="v2-settings-section__label">
            Data &amp; Setup
          </h2>
          <div className="v2-settings-card">
            <div className="v2-settings-row v2-settings-row--inline">
              <div className="v2-settings-row__info">
                <label htmlFor="settings-browser-steps" className="v2-settings-row__title">
                  Browser Agent max steps
                </label>
                <span className="v2-settings-row__desc">
                  Maximum tool steps allowed per reply (1–50)
                </span>
              </div>
              <input
                id="settings-browser-steps"
                type="number"
                min={1}
                max={50}
                className="v2-settings-input"
                style={{ width: 88 }}
                value={browserMaxSteps}
                onChange={(event) => {
                  const next = Number.parseInt(event.target.value, 10);
                  if (Number.isFinite(next)) {
                    setBrowserMaxSteps(next);
                  }
                }}
              />
            </div>

            <div className="v2-settings-row v2-settings-row--inline">
              <div className="v2-settings-row__info">
                <span className="v2-settings-row__title">Attachment Storage</span>
                <span className="v2-settings-row__desc">
                  {attStats
                    ? `${String(attStats.fileCount)} file${attStats.fileCount === 1 ? '' : 's'} · ${formatAttachmentSize(attStats.totalBytes)} used${attStats.overSoftLimit ? ' (over 500 MB soft limit)' : ''}`
                    : 'Local files stored under app data directory'}
                </span>
              </div>
              <button
                type="button"
                className="v2-settings-btn"
                onClick={() => {
                  void attachmentGcOrphans()
                    .then(async (gc) => {
                      const next = await attachmentStorageStats().catch(() => null);
                      if (next) {
                        setAttStats(next);
                      }
                      pushToast({
                        variant: 'success',
                        message: `Cleaned ${String(gc.removedFiles)} orphan file(s)`,
                      });
                    })
                    .catch(() => undefined);
                }}
              >
                Clean up orphans
              </button>
            </div>

            <div className="v2-settings-row">
              <div className="v2-settings-row__inline-head">
                <div className="v2-settings-row__info">
                  <span className="v2-settings-row__title">Chat History</span>
                  <span className="v2-settings-row__desc">
                    Clear all saved chat threads and messages
                  </span>
                </div>
                <button
                  type="button"
                  className="v2-settings-btn v2-btn--danger-outline"
                  onClick={() => {
                    setConfirmClearChat(true);
                  }}
                >
                  Clear all chat history
                </button>
              </div>
              {confirmClearChat && (
                <div className="v2-settings-confirm">
                  <span>Clear all chat threads and messages? This cannot be undone.</span>
                  <div className="v2-settings-confirm__actions">
                    <button
                      type="button"
                      className="v2-settings-btn v2-settings-btn--sm"
                      onClick={() => {
                        setConfirmClearChat(false);
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="v2-settings-btn v2-settings-btn--sm v2-btn--danger"
                      onClick={() => {
                        void clearAllHistory()
                          .then(() => {
                            setConfirmClearChat(false);
                            setClearError(null);
                            pushToast({
                              variant: 'success',
                              message: 'All chat history cleared',
                            });
                          })
                          .catch((err: unknown) => {
                            setConfirmClearChat(false);
                            setClearError(
                              err instanceof Error ? err.message : 'Failed to clear chat history',
                            );
                          });
                      }}
                    >
                      Confirm clear
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="v2-settings-row v2-settings-row--inline">
              <div className="v2-settings-row__info">
                <span className="v2-settings-row__title">First-Run Setup</span>
                <span className="v2-settings-row__desc">
                  Re-open local server and provider setup
                </span>
              </div>
              <button
                type="button"
                className="v2-settings-btn"
                onClick={() => {
                  resetOnboarding();
                }}
              >
                Open
              </button>
            </div>
          </div>
        </section>
      </div>
    </section>
  );
}

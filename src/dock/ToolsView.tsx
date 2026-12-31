import { useEffect, useMemo, useState, type ReactElement } from 'react';
import {
  browserCheckAvailable,
  browserClose,
  checkChromeAvailable,
  clearAllowedFolder,
  deleteSearchApiKey,
  getAllowedFolder,
  hasSearchApiKey,
  openInChrome,
  pickAllowedFolder,
  setSearchApiKey,
} from '../adapters';
import { filterManifests, useRegistryStore } from '../registry';
import { useAppStore } from '../store';
import {
  EmptyState,
  FieldError,
  SavedNotice,
  StatusBanner,
  StatusChip,
  pushToast,
  useSavedNotice,
  type StatusChipVariant,
} from '../ui';
import './WorkspaceViews.css';

interface ToolStatus {
  readonly variant: StatusChipVariant;
  readonly label: string;
}

function getToolStatus(
  tool: { id: string; enabled: boolean; comingSoon?: boolean },
  allowedFolder: string | null,
  hasSearchKey: boolean,
  hasChrome: boolean | null,
  hasBrowserAgent: boolean | null,
): ToolStatus {
  if (tool.comingSoon) {
    return { variant: 'info', label: 'Coming soon' };
  }
  if (!tool.enabled) {
    return { variant: 'disabled', label: 'Disabled' };
  }
  if (tool.id === 'tool.workspace-files' && !allowedFolder) {
    return { variant: 'needs-setup', label: 'Needs setup' };
  }
  if (tool.id === 'tool.web-search' && !hasSearchKey) {
    return { variant: 'needs-setup', label: 'Needs setup' };
  }
  if (tool.id === 'tool.chrome-browser' && hasChrome === false) {
    return { variant: 'needs-setup', label: 'Needs setup' };
  }
  if (tool.id === 'tool.browser-agent' && hasBrowserAgent === false) {
    return { variant: 'needs-setup', label: 'Needs setup' };
  }
  return { variant: 'ready', label: 'Ready' };
}

export function ToolsView(): ReactElement {
  const manifests = useRegistryStore((s) => s.manifests);
  const toggleManifest = useRegistryStore((s) => s.toggleManifest);
  const browserMaxSteps = useAppStore((s) => s.browserMaxSteps);
  const setBrowserMaxSteps = useAppStore((s) => s.setBrowserMaxSteps);

  const toolManifests = useMemo(() => filterManifests(manifests, 'tools', ''), [manifests]);
  const [selectedId, setSelectedId] = useState<string>(toolManifests[0]?.id ?? 'tool.workspace-files');

  const [allowedFolder, setAllowedFolder] = useState<string | null>(null);
  const [hasSearchKey, setHasSearchKey] = useState(false);
  const [hasChrome, setHasChrome] = useState<boolean | null>(null);
  const [hasBrowserAgent, setHasBrowserAgent] = useState<boolean | null>(null);
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [panelError, setPanelError] = useState<string | null>(null);
  const [keyError, setKeyError] = useState<string | null>(null);
  const { savedVisible, triggerSaved, clearSaved } = useSavedNotice();

  useEffect(() => {
    void Promise.all([
      getAllowedFolder(),
      hasSearchApiKey(),
      checkChromeAvailable(),
      browserCheckAvailable(),
    ])
      .then(([folder, hasKey, chromeOk, browserOk]) => {
        setAllowedFolder(folder);
        setHasSearchKey(hasKey);
        setHasChrome(chromeOk);
        setHasBrowserAgent(browserOk);
        setPanelError(null);
      })
      .catch((err: unknown) => {
        setPanelError(err instanceof Error ? err.message : 'Failed to load tool status.');
      });
  }, []);

  const selectedTool = useMemo(
    () => toolManifests.find((t) => t.id === selectedId) ?? toolManifests[0],
    [selectedId, toolManifests],
  );

  const selectedStatus = selectedTool
    ? getToolStatus(selectedTool, allowedFolder, hasSearchKey, hasChrome, hasBrowserAgent)
    : null;

  return (
    <section className="v2-page" aria-label="Tools">
      <header className="v2-page__header">
        <div>
          <h1 className="v2-page__title">Tools</h1>
          <p className="v2-page__subtitle">Control what the AI can access.</p>
        </div>
      </header>

      {panelError && <StatusBanner variant="error" message={panelError} />}

      <div className="v2-page__split">
        <div className="v2-page__list-col">
          {toolManifests.length === 0 ? (
            <EmptyState title="No tools available" />
          ) : (
            toolManifests.map((tool) => {
              const status = getToolStatus(
                tool,
                allowedFolder,
                hasSearchKey,
                hasChrome,
                hasBrowserAgent,
              );
              return (
                <div
                  key={tool.id}
                  className={`v2-list-card${selectedTool?.id === tool.id ? ' v2-list-card--active' : ''}`}
                >
                  <div className="v2-list-card__top">
                    <button
                      type="button"
                      className="rail-chat-row__select"
                      onClick={() => {
                        setSelectedId(tool.id);
                        setPanelError(null);
                        setKeyError(null);
                      }}
                    >
                      <span className="v2-list-card__title">{tool.name}</span>
                    </button>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={tool.enabled}
                      aria-label={`Toggle ${tool.name}`}
                      className={`v2-btn${tool.enabled ? ' v2-btn--primary' : ''}`}
                      disabled={tool.comingSoon}
                      onClick={() => {
                        toggleManifest(tool.id);
                      }}
                    >
                      {tool.enabled ? 'On' : 'Off'}
                    </button>
                  </div>
                  <StatusChip variant={status.variant} label={status.label} />
                </div>
              );
            })
          )}
        </div>

        {selectedTool && selectedStatus && (
          <div className="v2-detail-card">
            <div className="v2-detail-card__head">
              <div>
                <h2 className="v2-detail-card__title">{selectedTool.name}</h2>
                <p className="v2-detail-card__desc">{selectedTool.description}</p>
              </div>
              <StatusChip variant={selectedStatus.variant} label={selectedStatus.label} />
            </div>

            {selectedTool.id === 'tool.workspace-files' && (
              <div className="v2-field">
                <span className="v2-field__label">Selected folder</span>
                <div className="v2-sublist__row v2-sublist">
                  <span className="v2-input--mono">
                    {allowedFolder ?? 'No folder selected yet.'}
                  </span>
                  <div className="v2-page__header-actions">
                    <button
                      type="button"
                      className="v2-btn v2-btn--primary"
                      onClick={() => {
                        void pickAllowedFolder()
                          .then((folder) => {
                            if (folder) {
                              setAllowedFolder(folder);
                              setPanelError(null);
                            }
                          })
                          .catch((err: unknown) => {
                            setPanelError(
                              err instanceof Error ? err.message : 'Failed to select folder.',
                            );
                          });
                      }}
                    >
                      Choose folder
                    </button>
                    {allowedFolder && (
                      <button
                        type="button"
                        className="v2-btn"
                        onClick={() => {
                          void clearAllowedFolder()
                            .then(() => {
                              setAllowedFolder(null);
                              setPanelError(null);
                              pushToast({
                                variant: 'success',
                                message: 'Cleared connected folder',
                              });
                            })
                            .catch((err: unknown) => {
                              setPanelError(
                                err instanceof Error ? err.message : 'Failed to clear folder.',
                              );
                            });
                        }}
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {selectedTool.id === 'tool.web-search' && (
              <div className="v2-field">
                <label htmlFor="tools-brave-key" className="v2-field__label">
                  Brave Search API key ({hasSearchKey ? 'Saved in OS Keychain' : 'Not set'})
                </label>
                <div className="v2-page__header-actions">
                  <input
                    id="tools-brave-key"
                    type="password"
                    className="v2-input v2-input--mono"
                    placeholder="Enter Brave Search API key..."
                    value={apiKeyDraft}
                    aria-invalid={keyError ? true : undefined}
                    onChange={(event) => {
                      setApiKeyDraft(event.target.value);
                      if (keyError) {
                        setKeyError(null);
                      }
                    }}
                  />
                  <span className="ui-save-group">
                    <SavedNotice visible={savedVisible} />
                    <button
                      type="button"
                      className="v2-btn v2-btn--primary"
                      disabled={!apiKeyDraft.trim()}
                      onClick={() => {
                        void setSearchApiKey(apiKeyDraft)
                          .then(() => {
                            setHasSearchKey(true);
                            setApiKeyDraft('');
                            setKeyError(null);
                            triggerSaved();
                          })
                          .catch((err: unknown) => {
                            clearSaved();
                            setKeyError(
                              err instanceof Error ? err.message : 'Failed to save API key.',
                            );
                          });
                      }}
                    >
                      Save
                    </button>
                  </span>
                  {hasSearchKey && (
                    <button
                      type="button"
                      className="v2-btn"
                      onClick={() => {
                        void deleteSearchApiKey()
                          .then(() => {
                            setHasSearchKey(false);
                            setKeyError(null);
                            pushToast({
                              variant: 'success',
                              message: 'Removed API key from OS keychain',
                            });
                          })
                          .catch((err: unknown) => {
                            setKeyError(
                              err instanceof Error ? err.message : 'Failed to remove API key.',
                            );
                          });
                      }}
                    >
                      Remove
                    </button>
                  )}
                </div>
                <FieldError message={keyError} />
              </div>
            )}

            {selectedTool.id === 'tool.chrome-browser' && (
              <div className="v2-field">
                <span className="v2-field__label">Browser status</span>
                <div className="v2-sublist__row v2-sublist">
                  <span className="v2-input--mono">
                    {hasChrome === true
                      ? 'Google Chrome detected on this device.'
                      : hasChrome === false
                        ? 'Google Chrome not detected on this device.'
                        : 'Checking Google Chrome installation...'}
                  </span>
                  <div className="v2-page__header-actions">
                    <button
                      type="button"
                      className="v2-btn v2-btn--primary"
                      disabled={hasChrome === false}
                      onClick={() => {
                        void openInChrome('https://www.google.com')
                          .then((msg) => {
                            setPanelError(null);
                            pushToast({
                              variant: 'success',
                              message: msg || 'Opened Google Chrome',
                            });
                          })
                          .catch((err: unknown) => {
                            setPanelError(
                              err instanceof Error ? err.message : 'Failed to open Google Chrome.',
                            );
                          });
                      }}
                    >
                      Test in Chrome
                    </button>
                  </div>
                </div>
              </div>
            )}

            {selectedTool.id === 'tool.browser-agent' && (
              <div className="v2-field">
                <span className="v2-field__label">Browser Agent (CDP) status</span>
                <div className="v2-sublist__row v2-sublist">
                  <span className="v2-input--mono">
                    {hasBrowserAgent === true
                      ? 'Chrome or Edge detected (isolated profile).'
                      : hasBrowserAgent === false
                        ? 'Neither Google Chrome nor Microsoft Edge was detected.'
                        : 'Checking installed browsers...'}
                  </span>
                  <div className="v2-page__header-actions">
                    <button
                      type="button"
                      className="v2-btn"
                      onClick={() => {
                        void browserClose()
                          .then((msg) => {
                            setPanelError(null);
                            pushToast({
                              variant: 'success',
                              message: msg || 'Browser session closed',
                            });
                          })
                          .catch((err: unknown) => {
                            setPanelError(
                              err instanceof Error ? err.message : 'Failed to close browser.',
                            );
                          });
                      }}
                    >
                      Close browser session
                    </button>
                  </div>
                </div>
                <div className="v2-field" style={{ marginTop: 8 }}>
                  <label htmlFor="tools-browser-max-steps" className="v2-field__label">
                    Max steps per request (1–50)
                  </label>
                  <input
                    id="tools-browser-max-steps"
                    type="number"
                    min={1}
                    max={50}
                    className="v2-input v2-input--mono"
                    style={{ width: 120 }}
                    value={browserMaxSteps}
                    onChange={(event) => {
                      const next = Number.parseInt(event.target.value, 10);
                      if (Number.isFinite(next)) {
                        setBrowserMaxSteps(next);
                      }
                    }}
                  />
                </div>
              </div>
            )}

            <div className="v2-privacy-grid">
              <div className="v2-privacy-col">
                <h4>What it can access</h4>
                <p>
                  {selectedTool.id === 'tool.workspace-files'
                    ? 'Read-only access to the selected folder. It can list and read files, never change or delete them.'
                    : selectedTool.description}
                </p>
              </div>
              <div className="v2-privacy-col">
                <h4>Data &amp; privacy</h4>
                <p>
                  Local data stays on this device. Only approved excerpts or queries are sent to the
                  active model.
                </p>
              </div>
              <div className="v2-privacy-col">
                <h4>When it asks approval</h4>
                <p>Asks for one-time confirmation before accessing files or running external tools.</p>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

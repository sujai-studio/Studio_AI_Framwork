import {
  Folder,
  Globe,
  Monitor,
  Search,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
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
import { pluralize } from '../core';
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

function getToolIcon(toolId: string): LucideIcon {
  if (toolId === 'tool.workspace-files') return Folder;
  if (toolId === 'tool.web-search') return Search;
  if (toolId === 'tool.chrome-browser') return Globe;
  if (toolId === 'tool.browser-agent') return Monitor;
  return Wrench;
}

function getToolAccessSummary(toolId: string): string {
  if (toolId === 'tool.workspace-files') {
    return 'Read-only access to the single folder you pick. Never edits or deletes files.';
  }
  if (toolId === 'tool.web-search') {
    return 'Runs public web searches through the Brave Search API using your own key.';
  }
  if (toolId === 'tool.chrome-browser') {
    return 'Opens a requested URL in your installed Google Chrome browser.';
  }
  if (toolId === 'tool.browser-agent') {
    return 'Navigates and reads public web pages in an isolated Chrome/Edge profile with approval on every step.';
  }
  return 'Runs only after you approve the request.';
}

function getToolEgressSummary(toolId: string): string {
  if (toolId === 'tool.workspace-files') {
    return 'Only excerpts of files you approve are sent to the active model.';
  }
  if (toolId === 'tool.web-search') {
    return 'Only the approved search query leaves this device to api.search.brave.com.';
  }
  if (toolId === 'tool.chrome-browser') {
    return 'Opens the URL locally in Chrome; no page content is read back.';
  }
  if (toolId === 'tool.browser-agent') {
    return 'Approved URLs and actions hit the target site; page text goes to the active model (warns for cloud models).';
  }
  return 'Only approved request parameters leave this device.';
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
    return { variant: 'disabled', label: 'Off' };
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
  const [isLoading, setIsLoading] = useState(true);
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [panelError, setPanelError] = useState<string | null>(null);
  const [keyError, setKeyError] = useState<string | null>(null);
  const { savedVisible, triggerSaved, clearSaved } = useSavedNotice();

  const loadStatuses = (): void => {
    setIsLoading(true);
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
      })
      .finally(() => {
        setIsLoading(false);
      });
  };

  useEffect(() => {
    loadStatuses();
  }, []);

  const selectedTool = useMemo(
    () => toolManifests.find((t) => t.id === selectedId) ?? toolManifests[0],
    [selectedId, toolManifests],
  );

  const selectedStatus = selectedTool
    ? getToolStatus(selectedTool, allowedFolder, hasSearchKey, hasChrome, hasBrowserAgent)
    : null;

  const readyCount = useMemo(
    () =>
      toolManifests.filter(
        (t) =>
          getToolStatus(t, allowedFolder, hasSearchKey, hasChrome, hasBrowserAgent).variant ===
          'ready',
      ).length,
    [allowedFolder, hasBrowserAgent, hasChrome, hasSearchKey, toolManifests],
  );

  return (
    <section className="v2-page" aria-label="Tools">
      <header className="v2-page__header">
        <div>
          <div className="v2-page__title-row">
            <h1 className="v2-page__title">Tools</h1>
            <span className="v2-count-pill">
              {readyCount} / {toolManifests.length} ready
            </span>
          </div>
          <p className="v2-page__subtitle">
            Control what the AI can access, what leaves this device, and test each integration.
          </p>
        </div>
        <div className="v2-page__header-actions">
          <button
            type="button"
            className="v2-btn"
            disabled={isLoading}
            onClick={loadStatuses}
          >
            {isLoading ? 'Checking...' : 'Recheck status'}
          </button>
        </div>
      </header>

      {panelError && (
        <StatusBanner
          variant="error"
          message={panelError}
          actionLabel="Retry"
          onAction={loadStatuses}
        />
      )}

      {isLoading && (
        <StatusBanner variant="info" message="Checking local folders, keys, and browser availability..." />
      )}

      {toolManifests.length === 0 ? (
        <EmptyState
          title="No tools available"
          description="Installed tools will appear here when registered."
        />
      ) : (
        <div className="v2-tools-grid" aria-label="Tool permission cards">
          {toolManifests.map((tool) => {
            const status = getToolStatus(
              tool,
              allowedFolder,
              hasSearchKey,
              hasChrome,
              hasBrowserAgent,
            );
            const Icon = getToolIcon(tool.id);
            const isSelected = selectedTool?.id === tool.id;
            return (
              <div
                key={tool.id}
                className={`v2-gallery-card v2-gallery-card--interactive v2-tools-card${isSelected ? ' v2-gallery-card--active' : ''}`}
                onClick={() => {
                  setSelectedId(tool.id);
                  setPanelError(null);
                  setKeyError(null);
                }}
              >
                <div className="v2-gallery-card__top">
                  <div className="v2-gallery-card__identity">
                    <span className="v2-gallery-card__icon" aria-hidden="true">
                      <Icon size={16} strokeWidth={1.75} />
                    </span>
                    <div className="v2-tools-card__heading">
                      <h2 className="v2-gallery-card__title">{tool.name}</h2>
                      <StatusChip variant={status.variant} label={status.label} />
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={tool.enabled}
                    aria-label={`Toggle ${tool.name}`}
                    className={`v2-setting-switch${tool.enabled ? ' v2-setting-switch--on' : ''}`}
                    disabled={tool.comingSoon}
                    onClick={(event) => {
                      event.stopPropagation();
                      toggleManifest(tool.id);
                    }}
                  >
                    <span className="v2-setting-switch__thumb" aria-hidden="true" />
                  </button>
                </div>

                <p className="v2-tools-card__desc">{tool.description}</p>

                <div className="v2-tools-card__meta-grid">
                  <div className="v2-gallery-card__meta-item">
                    <span className="v2-tools-card__meta-label">What it can access</span>
                    <span className="v2-tools-card__meta-value">
                      {getToolAccessSummary(tool.id)}
                    </span>
                  </div>
                  <div className="v2-gallery-card__meta-item">
                    <span className="v2-tools-card__meta-label">What leaves my device</span>
                    <span className="v2-tools-card__meta-value">
                      {getToolEgressSummary(tool.id)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {selectedTool && selectedStatus && (
        <div className="v2-detail-card v2-tools-setup-card">
          <div className="v2-detail-card__head">
            <div>
              <div className="v2-detail-card__title-row">
                <h2 className="v2-detail-card__title">{selectedTool.name} setup &amp; test</h2>
                <StatusChip variant={selectedStatus.variant} label={selectedStatus.label} />
              </div>
              <p className="v2-detail-card__desc">
                {pluralize(1, 'tool')} selected · Asks for one-time approval before running.
              </p>
            </div>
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
        </div>
      )}
    </section>
  );
}

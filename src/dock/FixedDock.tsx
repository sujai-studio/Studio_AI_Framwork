import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import {
  deleteMemory,
  deleteSearchApiKey,
  getAllowedFolder,
  hasSearchApiKey,
  listMemories,
  pickAllowedFolder,
  saveMemory,
  setSearchApiKey,
  updateMemory,
  type MemoryRecord,
} from '../adapters';
import { resolveActiveModelName, useChatStore } from '../chat';
import { useOrbStore } from '../orb';
import { filterManifests, useRegistryStore, type ManifestType } from '../registry';
import { useAppStore } from '../store';
import { DockIcon } from './DockIcon';
import './FixedDock.css';

interface DockBlobConfig {
  readonly type: ManifestType;
  readonly label: string;
}

// Fixed, immutable dock items: users cannot edit, move, reorder, or remove them.
const DOCK_BLOBS: readonly DockBlobConfig[] = [
  { type: 'tools', label: 'Tools' },
  { type: 'agents', label: 'Agents' },
  { type: 'features', label: 'Features' },
  { type: 'models', label: 'Models' },
  { type: 'memory', label: 'Memory' },
] as const;

export function FixedDock(): ReactElement {
  const [activeType, setActiveType] = useState<ManifestType | null>(null);
  const [query, setQuery] = useState('');

  const [allowedFolder, setAllowedFolder] = useState<string | null>(null);
  const [hasSearchKey, setHasSearchKey] = useState(false);
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [toolsNote, setToolsNote] = useState<string | null>(null);

  const [memories, setMemories] = useState<MemoryRecord[]>([]);
  const [memKeyDraft, setMemKeyDraft] = useState('');
  const [memContentDraft, setMemContentDraft] = useState('');
  const [editingMemId, setEditingMemId] = useState<number | null>(null);
  const [editingKey, setEditingKey] = useState('');
  const [editingContent, setEditingContent] = useState('');
  const [memoryError, setMemoryError] = useState<string | null>(null);
  const [confirmClearFacts, setConfirmClearFacts] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const blobRefs = useRef<Record<ManifestType, HTMLButtonElement | null>>({
    tools: null,
    agents: null,
    features: null,
    models: null,
    memory: null,
  });

  const manifests = useRegistryStore((s) => s.manifests);
  const toggleManifest = useRegistryStore((s) => s.toggleManifest);
  const setManifestEnabled = useRegistryStore((s) => s.setManifestEnabled);
  const ollamaStatus = useRegistryStore((s) => s.ollamaStatus);
  const ollamaError = useRegistryStore((s) => s.ollamaError);
  const refreshOllamaModels = useRegistryStore((s) => s.refreshOllamaModels);

  const developerMode = useAppStore((s) => s.developerMode);
  const setDeveloperMode = useAppStore((s) => s.setDeveloperMode);
  const setReducedMotionOverride = useOrbStore((s) => s.setReducedMotionOverride);

  const preferredModel = useChatStore((s) => s.activeModel);
  const setActiveModel = useChatStore((s) => s.setActiveModel);

  const activeModelName = useMemo(
    () => resolveActiveModelName(preferredModel),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [manifests, preferredModel],
  );

  useEffect(() => {
    setManifestEnabled('feature.developer-mode', developerMode);
  }, [developerMode, setManifestEnabled]);

  useEffect(() => {
    if (activeType === 'models') {
      void refreshOllamaModels();
    } else if (activeType === 'tools') {
      void Promise.all([getAllowedFolder(), hasSearchApiKey()])
        .then(([folder, hasKey]) => {
          setAllowedFolder(folder);
          setHasSearchKey(hasKey);
        })
        .catch(() => undefined);
    } else if (activeType === 'memory') {
      void listMemories()
        .then((rows) => {
          setMemories(rows);
          setMemoryError(null);
        })
        .catch((err: unknown) => {
          setMemoryError(err instanceof Error ? err.message : 'Failed to load SQLite memories.');
        });
    }
  }, [activeType, refreshOllamaModels]);

  const categoryManifests = useMemo(() => {
    if (!activeType) {
      return [];
    }
    return filterManifests(manifests, activeType, '');
  }, [activeType, manifests]);

  const filteredManifests = useMemo(() => {
    if (!activeType) {
      return [];
    }
    return filterManifests(manifests, activeType, query);
  }, [activeType, manifests, query]);

  const enabledCount = useMemo(
    () => categoryManifests.filter((item) => item.enabled).length,
    [categoryManifests],
  );

  const activeBlob = useMemo(
    () => DOCK_BLOBS.find((blob) => blob.type === activeType) ?? null,
    [activeType],
  );

  useEffect(() => {
    if (activeType) {
      searchInputRef.current?.focus();
    }
  }, [activeType]);

  useEffect(() => {
    if (!activeType) {
      return undefined;
    }

    const handlePointerDown = (event: MouseEvent): void => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setActiveType(null);
        setQuery('');
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [activeType]);

  const closePanelAndRestoreFocus = (): void => {
    const previous = activeType;
    setActiveType(null);
    setQuery('');
    if (previous) {
      blobRefs.current[previous]?.focus();
    }
  };

  const handleRootKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape' && activeType) {
      event.preventDefault();
      closePanelAndRestoreFocus();
    }
  };

  const handleBlobKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    const total = DOCK_BLOBS.length;
    let nextIndex: number | null = null;

    if (event.key === 'ArrowRight') {
      nextIndex = (index + 1) % total;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (index - 1 + total) % total;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = total - 1;
    }

    if (nextIndex !== null) {
      event.preventDefault();
      const targetBlob = DOCK_BLOBS[nextIndex];
      if (targetBlob) {
        blobRefs.current[targetBlob.type]?.focus();
      }
    }
  };

  const handleBlobClick = (type: ManifestType): void => {
    setQuery('');
    setActiveType((current) => (current === type ? null : type));
  };

  return (
    <div ref={rootRef} className="dock-root" onKeyDown={handleRootKeyDown}>
      {activeType && activeBlob && (
        <section className="dock-panel" role="dialog" aria-label={`${activeBlob.label} registry`}>
          <header className="dock-panel__header">
            <h2 className="dock-panel__title">{activeBlob.label}</h2>
            <div className="dock-panel__header-actions">
              {activeType === 'models' && (
                <button
                  type="button"
                  className="dock-panel__refresh"
                  disabled={ollamaStatus === 'loading'}
                  onClick={() => {
                    void refreshOllamaModels();
                  }}
                >
                  {ollamaStatus === 'loading' ? 'Refreshing...' : 'Refresh'}
                </button>
              )}
              <span className="dock-panel__meta">
                {activeType === 'memory'
                  ? `${String(memories.length)} facts`
                  : `${String(enabledCount)}/${String(categoryManifests.length)} enabled`}
              </span>
            </div>
          </header>

          {activeType === 'models' && ollamaStatus === 'loading' && (
            <div className="dock-panel__banner dock-panel__banner--info" role="status">
              Checking local Ollama models (no API key required)...
            </div>
          )}

          {activeType === 'models' && ollamaError && ollamaStatus !== 'loading' && (
            <div className="dock-panel__banner dock-panel__banner--error" role="alert">
              {ollamaError}
            </div>
          )}

          <div className="dock-panel__search-wrap">
            <input
              ref={searchInputRef}
              type="search"
              className="dock-panel__search"
              value={query}
              placeholder={`Search ${activeBlob.label.toLowerCase()}...`}
              aria-label={`Search ${activeBlob.label}`}
              onChange={(event) => {
                setQuery(event.target.value);
              }}
            />
          </div>

          <div className="dock-panel__list" role="list">
            {activeType !== 'memory' &&
              (filteredManifests.length === 0 ? (
                <div className="dock-panel__empty">
                  No matching {activeBlob.label.toLowerCase()}.
                </div>
              ) : (
                filteredManifests.map((manifest) => (
                  <div key={manifest.id} className="dock-panel__item" role="listitem">
                    <div className="dock-panel__item-top">
                      <div className="dock-panel__item-info">
                        <span className="dock-panel__item-name">{manifest.name}</span>
                        {manifest.description && (
                          <span className="dock-panel__item-desc">{manifest.description}</span>
                        )}
                      </div>

                      <div className="dock-panel__item-actions">
                        {manifest.comingSoon ? (
                          <span className="dock-panel__coming-soon">Coming soon</span>
                        ) : (
                          manifest.type === 'models' &&
                          manifest.enabled && (
                            <button
                              type="button"
                              className={`dock-panel__use-btn${activeModelName === manifest.name ? ' dock-panel__use-btn--active' : ''}`}
                              onClick={() => {
                                setActiveModel(manifest.name);
                              }}
                            >
                              {activeModelName === manifest.name ? 'Active' : 'Use'}
                            </button>
                          )
                        )}

                        <button
                          type="button"
                          role="switch"
                          disabled={manifest.comingSoon}
                          aria-checked={manifest.enabled}
                          aria-label={`Toggle ${manifest.name}`}
                          className={`dock-switch${manifest.enabled ? ' dock-switch--on' : ''}`}
                          onClick={() => {
                            if (manifest.comingSoon) {
                              return;
                            }
                            if (manifest.id === 'feature.developer-mode') {
                              setDeveloperMode(!manifest.enabled);
                              return;
                            }
                            if (manifest.id === 'feature.reduced-motion') {
                              setReducedMotionOverride(!manifest.enabled ? true : null);
                            }
                            toggleManifest(manifest.id);
                          }}
                        >
                          <span className="dock-switch__thumb" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    {manifest.id === 'tool.workspace-files' && (
                      <>
                        <span className="dock-panel__sub-desc">
                          {allowedFolder ?? 'No folder selected yet.'}
                        </span>
                        <div className="dock-panel__sub-row">
                          <button
                            type="button"
                            className="dock-panel__use-btn"
                            onClick={() => {
                              void pickAllowedFolder()
                                .then((folder) => {
                                  if (folder) {
                                    setAllowedFolder(folder);
                                    setToolsNote(null);
                                  }
                                })
                                .catch((err: unknown) => {
                                  setToolsNote(
                                    err instanceof Error ? err.message : 'Failed to select folder.',
                                  );
                                });
                            }}
                          >
                            {allowedFolder ? 'Change Folder...' : 'Choose Folder...'}
                          </button>
                        </div>
                      </>
                    )}

                    {manifest.id === 'tool.web-search' && (
                      <>
                        <span className="dock-panel__sub-desc">
                          Brave API Key: {hasSearchKey ? 'Saved in OS Keychain' : 'Not set'}
                        </span>
                        <div className="dock-panel__sub-row">
                          <input
                            type="password"
                            className="dock-panel__sub-input"
                            placeholder="Enter Brave Search API key..."
                            aria-label="Brave Search API key"
                            value={apiKeyDraft}
                            onChange={(event) => {
                              setApiKeyDraft(event.target.value);
                            }}
                          />
                          <button
                            type="button"
                            className="dock-panel__use-btn"
                            disabled={apiKeyDraft.trim().length === 0}
                            onClick={() => {
                              void setSearchApiKey(apiKeyDraft)
                                .then(() => {
                                  setHasSearchKey(true);
                                  setApiKeyDraft('');
                                  setToolsNote('Saved API key to OS keychain.');
                                })
                                .catch((err: unknown) => {
                                  setToolsNote(
                                    err instanceof Error ? err.message : 'Failed to save API key.',
                                  );
                                });
                            }}
                          >
                            Save
                          </button>
                          {hasSearchKey && (
                            <button
                              type="button"
                              className="dock-panel__use-btn"
                              onClick={() => {
                                void deleteSearchApiKey()
                                  .then(() => {
                                    setHasSearchKey(false);
                                    setToolsNote('Removed API key from OS keychain.');
                                  })
                                  .catch((err: unknown) => {
                                    setToolsNote(
                                      err instanceof Error
                                        ? err.message
                                        : 'Failed to remove API key.',
                                    );
                                  });
                              }}
                            >
                              Remove
                            </button>
                          )}
                        </div>
                        {toolsNote && <span className="dock-panel__sub-desc">{toolsNote}</span>}
                      </>
                    )}
                  </div>
                ))
              ))}

            {activeType === 'memory' && (
              <div className="dock-panel__subsection">
                <div className="dock-panel__memory-head">
                  <span className="dock-panel__sub-title">
                    Saved Facts ({memories.length} in SQLite)
                  </span>
                  {memories.length > 0 &&
                    (confirmClearFacts ? (
                      <div className="dock-panel__sub-row">
                        <button
                          type="button"
                          className="dock-panel__use-btn dock-panel__use-btn--active"
                          onClick={() => {
                            void Promise.all(memories.map((m) => deleteMemory(m.id)))
                              .then(() => {
                                setMemories([]);
                                setConfirmClearFacts(false);
                                setMemoryError(null);
                              })
                              .catch((err: unknown) => {
                                setMemoryError(
                                  err instanceof Error ? err.message : 'Failed to clear facts.',
                                );
                              });
                          }}
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          className="dock-panel__use-btn"
                          onClick={() => {
                            setConfirmClearFacts(false);
                          }}
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="dock-panel__use-btn"
                        onClick={() => {
                          setConfirmClearFacts(true);
                        }}
                      >
                        Clear facts
                      </button>
                    ))}
                </div>
                {memoryError && <span className="dock-panel__sub-desc">{memoryError}</span>}
                <div className="dock-panel__sub-row">
                  <input
                    type="text"
                    className="dock-panel__sub-input"
                    placeholder="Topic key..."
                    aria-label="Memory key"
                    value={memKeyDraft}
                    onChange={(event) => {
                      setMemKeyDraft(event.target.value);
                    }}
                  />
                  <input
                    type="text"
                    className="dock-panel__sub-input"
                    placeholder="Fact to remember..."
                    aria-label="Memory content"
                    value={memContentDraft}
                    onChange={(event) => {
                      setMemContentDraft(event.target.value);
                    }}
                  />
                  <button
                    type="button"
                    className="dock-panel__use-btn"
                    disabled={
                      memKeyDraft.trim().length === 0 || memContentDraft.trim().length === 0
                    }
                    onClick={() => {
                      void saveMemory(memKeyDraft, memContentDraft)
                        .then((created) => {
                          setMemories((prev) => [created, ...prev]);
                          setMemKeyDraft('');
                          setMemContentDraft('');
                          setMemoryError(null);
                        })
                        .catch((err: unknown) => {
                          setMemoryError(
                            err instanceof Error ? err.message : 'Failed to save memory.',
                          );
                        });
                    }}
                  >
                    Add
                  </button>
                </div>

                {memories
                  .filter((rec) => {
                    const q = query.trim().toLowerCase();
                    if (!q) {
                      return true;
                    }
                    return (
                      rec.key.toLowerCase().includes(q) || rec.content.toLowerCase().includes(q)
                    );
                  })
                  .map((rec) => (
                    <div key={rec.id} className="dock-panel__memory-item">
                      {editingMemId === rec.id ? (
                        <>
                          <input
                            type="text"
                            className="dock-panel__sub-input"
                            aria-label="Edit memory key"
                            value={editingKey}
                            onChange={(event) => {
                              setEditingKey(event.target.value);
                            }}
                          />
                          <input
                            type="text"
                            className="dock-panel__sub-input"
                            aria-label="Edit memory content"
                            value={editingContent}
                            onChange={(event) => {
                              setEditingContent(event.target.value);
                            }}
                          />
                          <div className="dock-panel__sub-row">
                            <button
                              type="button"
                              className="dock-panel__use-btn dock-panel__use-btn--active"
                              onClick={() => {
                                void updateMemory(rec.id, editingKey, editingContent)
                                  .then((updated) => {
                                    setMemories((prev) =>
                                      prev.map((m) => (m.id === updated.id ? updated : m)),
                                    );
                                    setEditingMemId(null);
                                  })
                                  .catch((err: unknown) => {
                                    setMemoryError(
                                      err instanceof Error
                                        ? err.message
                                        : 'Failed to update memory.',
                                    );
                                  });
                              }}
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              className="dock-panel__use-btn"
                              onClick={() => {
                                setEditingMemId(null);
                              }}
                            >
                              Cancel
                            </button>
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="dock-panel__memory-head">
                            <span className="dock-panel__memory-key">{rec.key}</span>
                            <div className="dock-panel__sub-row">
                              <button
                                type="button"
                                className="dock-panel__use-btn"
                                onClick={() => {
                                  setEditingMemId(rec.id);
                                  setEditingKey(rec.key);
                                  setEditingContent(rec.content);
                                }}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                className="dock-panel__use-btn"
                                onClick={() => {
                                  void deleteMemory(rec.id)
                                    .then(() => {
                                      setMemories((prev) => prev.filter((m) => m.id !== rec.id));
                                    })
                                    .catch((err: unknown) => {
                                      setMemoryError(
                                        err instanceof Error
                                          ? err.message
                                          : 'Failed to delete memory.',
                                      );
                                    });
                                }}
                              >
                                Delete
                              </button>
                            </div>
                          </div>
                          <span className="dock-panel__memory-content">{rec.content}</span>
                        </>
                      )}
                    </div>
                  ))}
              </div>
            )}
          </div>
        </section>
      )}

      <nav aria-label="Dock">
        <div role="toolbar" aria-label="Registry categories" className="fixed-dock">
          {DOCK_BLOBS.map((blob, index) => {
            const isActive = activeType === blob.type;
            return (
              <button
                key={blob.type}
                ref={(el) => {
                  blobRefs.current[blob.type] = el;
                }}
                type="button"
                draggable={false}
                aria-expanded={isActive}
                aria-haspopup="dialog"
                className={`fixed-dock__blob${isActive ? ' fixed-dock__blob--active' : ''}`}
                onClick={() => {
                  handleBlobClick(blob.type);
                }}
                onKeyDown={(event) => {
                  handleBlobKeyDown(event, index);
                }}
              >
                <DockIcon name={blob.type} />
                <span className="fixed-dock__blob-label">{blob.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

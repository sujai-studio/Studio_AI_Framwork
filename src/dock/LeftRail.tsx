import {
  Bot,
  Cpu,
  Database,
  Home,
  MessageSquare,
  Settings,
  Sparkles,
  User,
  Wrench,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import {
  clearMemories,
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
import { pluralize } from '../core';
import { useOrbStore } from '../orb';
import { filterManifests, useAgentStore, useRegistryStore, type ManifestType } from '../registry';
import { useAppStore } from '../store';
import { AgentsPanel } from './AgentsPanel';
import { ChatsDrawerPanel } from './ChatsDrawerPanel';
import { ModelsPanel } from './ModelsPanel';
import { SettingsDrawerPanel } from './SettingsDrawerPanel';
import './FixedDock.css';
import './LeftRail.css';

export type RailSection = 'home' | 'chats' | ManifestType | 'settings';

interface RailItemConfig {
  readonly id: RailSection;
  readonly label: string;
  readonly icon: typeof Home;
  readonly group: 'primary' | 'bottom';
}

const RAIL_ITEMS: readonly RailItemConfig[] = [
  { id: 'home', label: 'Home', icon: Home, group: 'primary' },
  { id: 'chats', label: 'Chats', icon: MessageSquare, group: 'primary' },
  { id: 'agents', label: 'Agents', icon: Bot, group: 'primary' },
  { id: 'tools', label: 'Tools', icon: Wrench, group: 'primary' },
  { id: 'models', label: 'Models', icon: Cpu, group: 'primary' },
  { id: 'memory', label: 'Memory', icon: Database, group: 'primary' },
  { id: 'features', label: 'Features', icon: Sparkles, group: 'primary' },
  { id: 'settings', label: 'Settings', icon: Settings, group: 'bottom' },
] as const;

const MANIFEST_SECTIONS = new Set<RailSection>(['tools', 'agents', 'features', 'models', 'memory']);

function isManifestType(section: RailSection | null): section is ManifestType {
  return section !== null && MANIFEST_SECTIONS.has(section);
}

export function LeftRail(): ReactElement {
  const [activeDrawer, setActiveDrawer] = useState<Exclude<RailSection, 'home'> | null>(null);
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
  const triggerRefs = useRef<Partial<Record<RailSection, HTMLButtonElement | null>>>({});

  const manifests = useRegistryStore((s) => s.manifests);
  const toggleManifest = useRegistryStore((s) => s.toggleManifest);
  const setManifestEnabled = useRegistryStore((s) => s.setManifestEnabled);
  const providerModels = useRegistryStore((s) => s.providerModels);
  const modelsStatus = useRegistryStore((s) => s.modelsStatus);
  const refreshAllModels = useRegistryStore((s) => s.refreshAllModels);
  const agents = useAgentStore((s) => s.agents);

  const developerMode = useAppStore((s) => s.developerMode);
  const setDeveloperMode = useAppStore((s) => s.setDeveloperMode);
  const userName = useAppStore((s) => s.userName);
  const activeView = useAppStore((s) => s.activeView);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const requestedDrawer = useAppStore((s) => s.requestedDrawer);
  const requestDrawer = useAppStore((s) => s.requestDrawer);
  const setReducedMotionOverride = useOrbStore((s) => s.setReducedMotionOverride);

  useEffect(() => {
    if (requestedDrawer) {
      setQuery('');
      setActiveDrawer(requestedDrawer);
      requestDrawer(null);
    }
  }, [requestedDrawer, requestDrawer]);

  useEffect(() => {
    setManifestEnabled('feature.developer-mode', developerMode);
  }, [developerMode, setManifestEnabled]);

  useEffect(() => {
    if (activeDrawer === 'models') {
      void refreshAllModels();
    } else if (activeDrawer === 'tools') {
      void Promise.all([getAllowedFolder(), hasSearchApiKey()])
        .then(([folder, hasKey]) => {
          setAllowedFolder(folder);
          setHasSearchKey(hasKey);
        })
        .catch(() => undefined);
    } else if (activeDrawer === 'memory') {
      void listMemories()
        .then((rows) => {
          setMemories(rows);
          setMemoryError(null);
        })
        .catch((err: unknown) => {
          setMemoryError(err instanceof Error ? err.message : 'Failed to load SQLite memories.');
        });
    }
  }, [activeDrawer, refreshAllModels]);

  const categoryManifests = useMemo(() => {
    if (!isManifestType(activeDrawer)) {
      return [];
    }
    return filterManifests(manifests, activeDrawer, '');
  }, [activeDrawer, manifests]);

  const filteredManifests = useMemo(() => {
    if (!isManifestType(activeDrawer)) {
      return [];
    }
    return filterManifests(manifests, activeDrawer, query);
  }, [activeDrawer, manifests, query]);

  const enabledCount = useMemo(
    () => categoryManifests.filter((item) => item.enabled).length,
    [categoryManifests],
  );

  const activeConfig = useMemo(
    () => RAIL_ITEMS.find((item) => item.id === activeDrawer) ?? null,
    [activeDrawer],
  );

  useEffect(() => {
    if (activeDrawer && activeDrawer !== 'settings') {
      searchInputRef.current?.focus();
    }
  }, [activeDrawer]);

  useEffect(() => {
    if (!activeDrawer) {
      return undefined;
    }

    const handlePointerDown = (event: MouseEvent): void => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setActiveDrawer(null);
        setQuery('');
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [activeDrawer]);

  const closeDrawerAndRestoreFocus = (): void => {
    const previous = activeDrawer;
    setActiveDrawer(null);
    setQuery('');
    if (previous) {
      triggerRefs.current[previous]?.focus();
    }
  };

  const handleRootKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape' && activeDrawer) {
      event.preventDefault();
      closeDrawerAndRestoreFocus();
    }
  };

  const handleRailKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    const total = RAIL_ITEMS.length;
    let nextIndex: number | null = null;

    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
      nextIndex = (index + 1) % total;
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
      nextIndex = (index - 1 + total) % total;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = total - 1;
    }

    if (nextIndex !== null) {
      event.preventDefault();
      const target = RAIL_ITEMS[nextIndex];
      if (target) {
        triggerRefs.current[target.id]?.focus();
      }
    }
  };

  const handleItemClick = (id: RailSection): void => {
    setQuery('');
    if (id === 'home') {
      setActiveDrawer(null);
      setActiveView('home');
      return;
    }
    setActiveDrawer((current) => (current === id ? null : id));
  };

  const primaryItems = RAIL_ITEMS.filter((item) => item.group === 'primary');
  const bottomItems = RAIL_ITEMS.filter((item) => item.group === 'bottom');
  const profileInitial = userName.trim().charAt(0).toUpperCase();

  return (
    <div ref={rootRef} className="rail-root" onKeyDown={handleRootKeyDown}>
      <nav className="left-rail" aria-label="Primary navigation">
        <div className="left-rail__brand" title="Studio AI" aria-label="Studio AI">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle cx="12" cy="12" r="8" stroke="currentColor" strokeWidth="1.75" />
            <circle cx="12" cy="12" r="3" fill="currentColor" />
          </svg>
        </div>

        <div className="left-rail__group" role="toolbar" aria-label="Workspace sections">
          {primaryItems.map((item) => {
            const index = RAIL_ITEMS.findIndex((r) => r.id === item.id);
            const Icon = item.icon;
            const isActive =
              item.id === 'home'
                ? activeView === 'home' && activeDrawer === null
                : activeDrawer === item.id;
            return (
              <button
                key={item.id}
                ref={(el) => {
                  triggerRefs.current[item.id] = el;
                }}
                type="button"
                aria-label={item.label}
                aria-expanded={item.id === 'home' ? undefined : isActive}
                aria-haspopup={item.id === 'home' ? undefined : 'dialog'}
                data-tooltip={item.label}
                title={item.label}
                className={`left-rail__btn${isActive ? ' left-rail__btn--active' : ''}`}
                onClick={() => {
                  handleItemClick(item.id);
                }}
                onKeyDown={(event) => {
                  handleRailKeyDown(event, index);
                }}
              >
                <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
              </button>
            );
          })}
        </div>

        <div className="left-rail__bottom">
          {bottomItems.map((item) => {
            const index = RAIL_ITEMS.findIndex((r) => r.id === item.id);
            const Icon = item.icon;
            const isActive = activeDrawer === item.id;
            return (
              <button
                key={item.id}
                ref={(el) => {
                  triggerRefs.current[item.id] = el;
                }}
                type="button"
                aria-label={item.label}
                aria-expanded={isActive}
                aria-haspopup="dialog"
                data-tooltip={item.label}
                title={item.label}
                className={`left-rail__btn${isActive ? ' left-rail__btn--active' : ''}`}
                onClick={() => {
                  handleItemClick(item.id);
                }}
                onKeyDown={(event) => {
                  handleRailKeyDown(event, index);
                }}
              >
                <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
              </button>
            );
          })}

          <button
            type="button"
            className="left-rail__avatar"
            aria-label={userName ? `Profile: ${userName}` : 'Profile settings'}
            title={userName ? `${userName} (Local)` : 'Local Profile'}
            data-tooltip={userName ? userName : 'Profile'}
            onClick={() => {
              setQuery('');
              setActiveDrawer('settings');
            }}
          >
            {profileInitial ? (
              <span>{profileInitial}</span>
            ) : (
              <User size={16} strokeWidth={1.75} aria-hidden="true" />
            )}
          </button>
        </div>
      </nav>

      {activeDrawer && activeConfig && (
        <section
          className="rail-drawer"
          role="dialog"
          aria-label={`${activeConfig.label} drawer`}
        >
          <header className="dock-panel__header">
            <h2 className="dock-panel__title">{activeConfig.label}</h2>
            <div className="dock-panel__header-actions">
              {activeDrawer === 'models' && (
                <button
                  type="button"
                  className="dock-panel__refresh"
                  disabled={modelsStatus === 'loading'}
                  onClick={() => {
                    void refreshAllModels();
                  }}
                >
                  {modelsStatus === 'loading' ? 'Refreshing...' : 'Refresh'}
                </button>
              )}
              {isManifestType(activeDrawer) && (
                <span className="dock-panel__meta">
                  {activeDrawer === 'memory'
                    ? pluralize(memories.length, 'fact')
                    : activeDrawer === 'models'
                      ? pluralize(providerModels.length, 'model')
                      : activeDrawer === 'agents'
                        ? pluralize(agents.length, 'agent')
                        : `${String(enabledCount)}/${String(categoryManifests.length)} enabled`}
                </span>
              )}
              <button
                type="button"
                className="dock-panel__icon-btn"
                aria-label={`Close ${activeConfig.label}`}
                title="Close"
                onClick={closeDrawerAndRestoreFocus}
              >
                <X size={16} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
          </header>

          {activeDrawer !== 'settings' && (
            <div className="dock-panel__search-wrap">
              <input
                ref={searchInputRef}
                type="search"
                className="dock-panel__search"
                value={query}
                placeholder={`Search ${activeConfig.label.toLowerCase()}...`}
                aria-label={`Search ${activeConfig.label}`}
                onChange={(event) => {
                  setQuery(event.target.value);
                }}
              />
            </div>
          )}

          <div className="dock-panel__list" role="list">
            {activeDrawer === 'chats' && (
              <ChatsDrawerPanel
                query={query}
                onSelectThread={() => {
                  setActiveDrawer(null);
                }}
              />
            )}
            {activeDrawer === 'settings' && <SettingsDrawerPanel />}
            {activeDrawer === 'models' && <ModelsPanel query={query} />}
            {activeDrawer === 'agents' && <AgentsPanel query={query} />}

            {isManifestType(activeDrawer) &&
              activeDrawer !== 'memory' &&
              activeDrawer !== 'models' &&
              activeDrawer !== 'agents' &&
              (filteredManifests.length === 0 ? (
                <div className="dock-panel__empty">
                  No matching {activeConfig.label.toLowerCase()}.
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
                        {manifest.comingSoon && (
                          <span className="dock-panel__coming-soon">Coming soon</span>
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

            {activeDrawer === 'memory' && (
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
                            void clearMemories()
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
    </div>
  );
}

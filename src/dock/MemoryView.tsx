import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import {
  clearMemories,
  deleteMemory,
  listMemories,
  saveMemory,
  updateMemory,
  type MemoryRecord,
} from '../adapters';
import { useAppStore } from '../store';
import { EmptyState, SavedNotice, StatusBanner, pushToast, useSavedNotice } from '../ui';
import './WorkspaceViews.css';

export function MemoryView(): ReactElement {
  const bumpMemoryVersion = useAppStore((s) => s.bumpMemoryVersion);
  const memoryVersion = useAppStore((s) => s.memoryVersion);
  const [memories, setMemories] = useState<MemoryRecord[]>([]);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<number | 'new' | null>(null);
  const [keyDraft, setKeyDraft] = useState('');
  const [contentDraft, setContentDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const { savedVisible, triggerSaved, clearSaved } = useSavedNotice();

  const loadAll = (): void => {
    void listMemories()
      .then((rows) => {
        setMemories(rows);
        setError(null);
        if (rows.length > 0 && selectedId === null) {
          const first = rows[0];
          if (first) {
            setSelectedId(first.id);
            setKeyDraft(first.key);
            setContentDraft(first.content);
          }
        }
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'Failed to load SQLite memories.');
      });
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memoryVersion]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return memories;
    }
    return memories.filter(
      (m) => m.key.toLowerCase().includes(q) || m.content.toLowerCase().includes(q),
    );
  }, [memories, query]);

  const selectRecord = (rec: MemoryRecord): void => {
    setSelectedId(rec.id);
    setKeyDraft(rec.key);
    setContentDraft(rec.content);
    setConfirmDelete(false);
    setError(null);
  };

  const handleNewMemory = (): void => {
    setSelectedId('new');
    setKeyDraft('');
    setContentDraft('');
    setConfirmDelete(false);
    setError(null);
  };

  const handleSave = (): void => {
    const cleanKey = keyDraft.trim();
    const cleanContent = contentDraft.trim();
    if (!cleanKey || !cleanContent || isSaving) {
      return;
    }
    setIsSaving(true);
    if (selectedId === 'new' || selectedId === null) {
      void saveMemory(cleanKey, cleanContent)
        .then((created) => {
          setMemories((prev) => [created, ...prev]);
          setSelectedId(created.id);
          setError(null);
          triggerSaved();
          bumpMemoryVersion();
        })
        .catch((err: unknown) => {
          clearSaved();
          setError(err instanceof Error ? err.message : 'Failed to save memory.');
        })
        .finally(() => {
          setIsSaving(false);
        });
    } else {
      void updateMemory(selectedId, cleanKey, cleanContent)
        .then((updated) => {
          setMemories((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
          setError(null);
          triggerSaved();
          bumpMemoryVersion();
        })
        .catch((err: unknown) => {
          clearSaved();
          setError(err instanceof Error ? err.message : 'Failed to update memory.');
        })
        .finally(() => {
          setIsSaving(false);
        });
    }
  };

  const handleDelete = (): void => {
    if (typeof selectedId !== 'number') {
      return;
    }
    void deleteMemory(selectedId)
      .then(() => {
        const remaining = memories.filter((m) => m.id !== selectedId);
        setMemories(remaining);
        setConfirmDelete(false);
        bumpMemoryVersion();
        pushToast({ variant: 'success', message: 'Memory deleted' });
        const next = remaining[0];
        if (next) {
          selectRecord(next);
        } else {
          setSelectedId('new');
          setKeyDraft('');
          setContentDraft('');
        }
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'Failed to delete memory.');
      });
  };

  return (
    <section className="v2-page" aria-label="Memory">
      <header className="v2-page__header">
        <div>
          <h1 className="v2-page__title">Memory</h1>
          <p className="v2-page__subtitle">Manage facts Studio AI stores locally on this device.</p>
        </div>
        <div className="v2-page__header-actions">
          {memories.length > 0 &&
            (confirmClearAll ? (
              <>
                <button
                  type="button"
                  className="v2-btn v2-btn--danger"
                  onClick={() => {
                    void clearMemories()
                      .then(() => {
                        setMemories([]);
                        setSelectedId('new');
                        setKeyDraft('');
                        setContentDraft('');
                        setConfirmClearAll(false);
                        bumpMemoryVersion();
                        pushToast({ variant: 'success', message: 'All memories cleared' });
                      })
                      .catch((err: unknown) => {
                        setError(err instanceof Error ? err.message : 'Failed to clear memories.');
                      });
                  }}
                >
                  Confirm clear all
                </button>
                <button
                  type="button"
                  className="v2-btn"
                  onClick={() => {
                    setConfirmClearAll(false);
                  }}
                >
                  Cancel
                </button>
              </>
            ) : (
              <button
                type="button"
                className="v2-btn"
                onClick={() => {
                  setConfirmClearAll(true);
                }}
              >
                Clear all
              </button>
            ))}
          <button type="button" className="v2-btn v2-btn--primary" onClick={handleNewMemory}>
            <Plus size={15} strokeWidth={2} aria-hidden="true" />
            <span>Add memory</span>
          </button>
        </div>
      </header>

      {error && <StatusBanner variant="error" message={error} />}

      <div className="v2-page__split">
        <div className="v2-page__list-col">
          <input
            type="search"
            className="v2-page__search"
            placeholder="Search memories"
            aria-label="Search memories"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
            }}
          />

          {filtered.length === 0 ? (
            <EmptyState
              title={memories.length === 0 ? 'No saved memories yet' : 'No matching memories'}
              description={
                memories.length === 0
                  ? 'Add facts you want Studio AI to remember locally.'
                  : 'Try a different search term.'
              }
            />
          ) : (
            filtered.map((rec) => (
              <button
                key={rec.id}
                type="button"
                className={`v2-list-card${selectedId === rec.id ? ' v2-list-card--active' : ''}`}
                onClick={() => {
                  selectRecord(rec);
                }}
              >
                <div className="v2-list-card__top">
                  <span className="v2-list-card__title">{rec.key}</span>
                  <span className="v2-list-card__meta">Local SQLite</span>
                </div>
                <span className="v2-list-card__desc">{rec.content}</span>
              </button>
            ))
          )}
        </div>

        <div className="v2-detail-card">
          <div className="v2-detail-card__head">
            <div>
              <h2 className="v2-detail-card__title">
                {selectedId === 'new' || selectedId === null
                  ? 'New memory'
                  : (memories.find((m) => m.id === selectedId)?.key ?? 'Memory')}
              </h2>
              <p className="v2-detail-card__desc">Stored locally in SQLite</p>
            </div>
          </div>

          <div className="v2-field">
            <label htmlFor="memory-category" className="v2-field__label">
              Category
            </label>
            <input
              id="memory-category"
              type="text"
              className="v2-input"
              placeholder="e.g. Environment, Projects, Preferences"
              value={keyDraft}
              onChange={(event) => {
                setKeyDraft(event.target.value);
              }}
            />
          </div>

          <div className="v2-field">
            <label htmlFor="memory-fact" className="v2-field__label">
              Fact
            </label>
            <textarea
              id="memory-fact"
              className="v2-textarea"
              placeholder="Fact to remember..."
              value={contentDraft}
              onChange={(event) => {
                setContentDraft(event.target.value);
              }}
            />
          </div>

          <div className="v2-detail-footer">
            {typeof selectedId === 'number' ? (
              confirmDelete ? (
                <div className="v2-page__header-actions">
                  <button type="button" className="v2-btn v2-btn--primary" onClick={handleDelete}>
                    Confirm delete
                  </button>
                  <button
                    type="button"
                    className="v2-btn"
                    onClick={() => {
                      setConfirmDelete(false);
                    }}
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="v2-btn"
                  onClick={() => {
                    setConfirmDelete(true);
                  }}
                >
                  <Trash2 size={14} strokeWidth={1.75} aria-hidden="true" />
                  <span>Delete memory</span>
                </button>
              )
            ) : (
              <span />
            )}

            <span className="ui-save-group">
              <SavedNotice visible={savedVisible} />
              <button
                type="button"
                className="v2-btn v2-btn--primary"
                disabled={!keyDraft.trim() || !contentDraft.trim() || isSaving}
                onClick={handleSave}
              >
                {isSaving ? 'Saving...' : 'Save'}
              </button>
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}

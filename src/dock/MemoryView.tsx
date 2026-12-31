import { Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import {
  clearMemories,
  deleteMemory,
  listMemories,
  saveMemory,
  updateMemory,
  type MemoryRecord,
} from '../adapters';
import { pluralize } from '../core';
import { useAppStore } from '../store';
import { EmptyState, SavedNotice, StatusBanner, pushToast, useSavedNotice } from '../ui';
import './WorkspaceViews.css';

interface PendingDelete {
  readonly record: MemoryRecord;
  readonly timer: ReturnType<typeof setTimeout>;
}

function groupMemoriesByDate(rows: readonly MemoryRecord[]): {
  today: MemoryRecord[];
  yesterday: MemoryRecord[];
  earlier: MemoryRecord[];
} {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;

  const today: MemoryRecord[] = [];
  const yesterday: MemoryRecord[] = [];
  const earlier: MemoryRecord[] = [];

  for (const row of rows) {
    const ts = row.updated_at || row.created_at;
    if (ts >= startOfToday) {
      today.push(row);
    } else if (ts >= startOfYesterday) {
      yesterday.push(row);
    } else {
      earlier.push(row);
    }
  }
  return { today, yesterday, earlier };
}

function formatFactTime(timestampMs: number): string {
  if (!timestampMs) {
    return '';
  }
  return new Date(timestampMs).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function MemoryView(): ReactElement {
  const bumpMemoryVersion = useAppStore((s) => s.bumpMemoryVersion);
  const memoryVersion = useAppStore((s) => s.memoryVersion);

  const [memories, setMemories] = useState<MemoryRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [quickCategory, setQuickCategory] = useState('');
  const [quickFact, setQuickFact] = useState('');
  const [isAdding, setIsAdding] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editKey, setEditKey] = useState('');
  const [editContent, setEditContent] = useState('');
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  const pendingDeleteRef = useRef<PendingDelete | null>(null);
  const { savedVisible, triggerSaved, clearSaved } = useSavedNotice();

  pendingDeleteRef.current = pendingDelete;

  const loadAll = (): void => {
    setIsLoading(true);
    void listMemories()
      .then((rows) => {
        setMemories(rows);
        setError(null);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'Failed to load SQLite memories.');
      })
      .finally(() => {
        setIsLoading(false);
      });
  };

  useEffect(() => {
    loadAll();
  }, [memoryVersion]);

  useEffect(() => {
    return () => {
      const pending = pendingDeleteRef.current;
      if (pending) {
        clearTimeout(pending.timer);
        void deleteMemory(pending.record.id).catch(() => undefined);
      }
    };
  }, []);

  const commitDelete = (record: MemoryRecord): void => {
    void deleteMemory(record.id)
      .then(() => {
        bumpMemoryVersion();
      })
      .catch((err: unknown) => {
        setMemories((prev) => [record, ...prev]);
        setError(err instanceof Error ? err.message : 'Failed to delete memory.');
      });
  };

  const handleQuickAdd = (): void => {
    const cleanFact = quickFact.trim();
    if (!cleanFact || isAdding) {
      return;
    }
    const cleanCategory = quickCategory.trim() || 'General';
    setIsAdding(true);
    void saveMemory(cleanCategory, cleanFact)
      .then((created) => {
        setMemories((prev) => [created, ...prev]);
        setQuickFact('');
        setQuickCategory('');
        setError(null);
        triggerSaved();
        bumpMemoryVersion();
      })
      .catch((err: unknown) => {
        clearSaved();
        setError(err instanceof Error ? err.message : 'Failed to save memory.');
      })
      .finally(() => {
        setIsAdding(false);
      });
  };

  const startEdit = (rec: MemoryRecord): void => {
    setEditingId(rec.id);
    setEditKey(rec.key);
    setEditContent(rec.content);
    setError(null);
  };

  const handleSaveEdit = (id: number): void => {
    const cleanKey = editKey.trim();
    const cleanContent = editContent.trim();
    if (!cleanKey || !cleanContent || isSavingEdit) {
      return;
    }
    setIsSavingEdit(true);
    void updateMemory(id, cleanKey, cleanContent)
      .then((updated) => {
        setMemories((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
        setEditingId(null);
        setError(null);
        pushToast({ variant: 'success', message: 'Memory updated' });
        bumpMemoryVersion();
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'Failed to update memory.');
      })
      .finally(() => {
        setIsSavingEdit(false);
      });
  };

  const handleDeleteWithUndo = (record: MemoryRecord): void => {
    if (pendingDelete) {
      clearTimeout(pendingDelete.timer);
      commitDelete(pendingDelete.record);
    }
    setMemories((prev) => prev.filter((m) => m.id !== record.id));
    if (editingId === record.id) {
      setEditingId(null);
    }
    const timer = setTimeout(() => {
      setPendingDelete(null);
      commitDelete(record);
    }, 5000);
    setPendingDelete({ record, timer });
  };

  const handleUndoDelete = (): void => {
    if (!pendingDelete) {
      return;
    }
    clearTimeout(pendingDelete.timer);
    setMemories((prev) => [pendingDelete.record, ...prev]);
    setPendingDelete(null);
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return memories;
    }
    return memories.filter(
      (m) => m.key.toLowerCase().includes(q) || m.content.toLowerCase().includes(q),
    );
  }, [memories, query]);

  const grouped = useMemo(() => groupMemoriesByDate(filtered), [filtered]);

  const renderGroup = (label: string, rows: readonly MemoryRecord[]): ReactElement | null => {
    if (rows.length === 0) {
      return null;
    }
    return (
      <div className="v2-date-group">
        <h2 className="v2-section-label">{label}</h2>
        <div className="v2-card-grid v2-card-grid--wide">
          {rows.map((rec) => {
            const isEditing = editingId === rec.id;
            return (
              <article key={rec.id} className="v2-fact-card">
                {isEditing ? (
                  <>
                    <div className="v2-field">
                      <label htmlFor={`memory-key-${String(rec.id)}`} className="v2-field__label">
                        Category
                      </label>
                      <input
                        id={`memory-key-${String(rec.id)}`}
                        type="text"
                        className="v2-input"
                        value={editKey}
                        onChange={(event) => {
                          setEditKey(event.target.value);
                        }}
                      />
                    </div>
                    <div className="v2-field">
                      <label htmlFor={`memory-content-${String(rec.id)}`} className="v2-field__label">
                        Fact
                      </label>
                      <textarea
                        id={`memory-content-${String(rec.id)}`}
                        className="v2-textarea"
                        value={editContent}
                        onChange={(event) => {
                          setEditContent(event.target.value);
                        }}
                      />
                    </div>
                    <div className="v2-page__header-actions">
                      <button
                        type="button"
                        className="v2-btn v2-btn--primary v2-btn--sm"
                        disabled={!editKey.trim() || !editContent.trim() || isSavingEdit}
                        onClick={() => {
                          handleSaveEdit(rec.id);
                        }}
                      >
                        {isSavingEdit ? 'Saving...' : 'Save'}
                      </button>
                      <button
                        type="button"
                        className="v2-btn v2-btn--sm"
                        onClick={() => {
                          setEditingId(null);
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="v2-fact-card__head">
                      <div className="v2-chip-row">
                        <span className="v2-chip">{rec.key}</span>
                        <span className="v2-list-card__meta">
                          {formatFactTime(rec.updated_at || rec.created_at)}
                        </span>
                      </div>
                      <div className="v2-fact-card__actions">
                        <button
                          type="button"
                          className="v2-icon-btn"
                          aria-label={`Edit memory ${rec.key}`}
                          title="Edit"
                          onClick={() => {
                            startEdit(rec);
                          }}
                        >
                          <Pencil size={13} strokeWidth={1.75} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="v2-icon-btn v2-icon-btn--danger"
                          aria-label={`Delete memory ${rec.key}`}
                          title="Delete"
                          onClick={() => {
                            handleDeleteWithUndo(rec);
                          }}
                        >
                          <Trash2 size={13} strokeWidth={1.75} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                    <p className="v2-fact-card__content">{rec.content}</p>
                  </>
                )}
              </article>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <section className="v2-page" aria-label="Memory">
      <header className="v2-page__header">
        <div>
          <div className="v2-page__title-row">
            <h1 className="v2-page__title">Memory</h1>
            <span className="v2-count-pill">{pluralize(memories.length, 'fact')}</span>
          </div>
          <p className="v2-page__subtitle">
            Manage facts Studio AI stores locally on this device in SQLite.
          </p>
        </div>
        <div className="v2-page__header-actions">
          {memories.length > 0 &&
            (confirmClearAll ? (
              <>
                <button
                  type="button"
                  className="v2-btn v2-btn--danger"
                  onClick={() => {
                    if (pendingDelete) {
                      clearTimeout(pendingDelete.timer);
                      setPendingDelete(null);
                    }
                    void clearMemories()
                      .then(() => {
                        setMemories([]);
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
                className="v2-btn v2-btn--danger-outline"
                onClick={() => {
                  setConfirmClearAll(true);
                }}
              >
                Clear all
              </button>
            ))}
        </div>
      </header>

      {/* Quick Remember that... bar */}
      <form
        className="v2-quick-bar"
        onSubmit={(event) => {
          event.preventDefault();
          handleQuickAdd();
        }}
      >
        <input
          type="text"
          className="v2-input"
          placeholder="Category (e.g. Work)"
          aria-label="Memory category"
          value={quickCategory}
          onChange={(event) => {
            setQuickCategory(event.target.value);
          }}
        />
        <input
          type="text"
          className="v2-input"
          placeholder="Remember that..."
          aria-label="Remember that"
          value={quickFact}
          onChange={(event) => {
            setQuickFact(event.target.value);
          }}
        />
        <span className="ui-save-group">
          <SavedNotice visible={savedVisible} />
          <button
            type="submit"
            className="v2-btn v2-btn--primary"
            disabled={!quickFact.trim() || isAdding}
          >
            <Plus size={15} strokeWidth={2} aria-hidden="true" />
            <span>{isAdding ? 'Saving...' : 'Remember'}</span>
          </button>
        </span>
      </form>

      {error && (
        <StatusBanner
          variant="error"
          message={error}
          actionLabel="Retry"
          onAction={loadAll}
        />
      )}

      {pendingDelete && (
        <div className="v2-undo-bar" role="status" aria-live="polite">
          <span>Deleted &ldquo;{pendingDelete.record.key}&rdquo;.</span>
          <button
            type="button"
            className="v2-btn v2-btn--sm"
            onClick={handleUndoDelete}
          >
            <RotateCcw size={13} strokeWidth={1.75} aria-hidden="true" />
            <span>Undo</span>
          </button>
        </div>
      )}

      <div className="v2-toolbar">
        <input
          type="search"
          className="v2-page__search v2-toolbar__search"
          placeholder="Search memories"
          aria-label="Search memories"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
          }}
        />
      </div>

      {isLoading ? (
        <StatusBanner variant="info" message="Loading local memories..." />
      ) : filtered.length === 0 ? (
        <EmptyState
          title={memories.length === 0 ? 'No saved memories yet' : 'No matching memories'}
          description={
            memories.length === 0
              ? 'Use the "Remember that..." bar above to save local facts.'
              : 'Try a different search term.'
          }
          {...(memories.length > 0 && query
            ? {
                actionLabel: 'Clear search',
                onAction: () => {
                  setQuery('');
                },
              }
            : {})}
        />
      ) : (
        <>
          {renderGroup('Today', grouped.today)}
          {renderGroup('Yesterday', grouped.yesterday)}
          {renderGroup('Earlier', grouped.earlier)}
        </>
      )}
    </section>
  );
}

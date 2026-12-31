import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useState, type ReactElement } from 'react';
import { useChatStore } from '../chat';
import { pluralize } from '../core';
import { useAppStore } from '../store';

interface ChatsDrawerPanelProps {
  readonly query: string;
  readonly onSelectThread?: () => void;
}

export function ChatsDrawerPanel({ query, onSelectThread }: ChatsDrawerPanelProps): ReactElement {
  const threads = useChatStore((s) => s.threads);
  const activeThreadId = useChatStore((s) => s.activeThreadId);
  const selectThread = useChatStore((s) => s.selectThread);
  const startNewChat = useChatStore((s) => s.startNewChat);
  const renameThread = useChatStore((s) => s.renameThread);
  const deleteThread = useChatStore((s) => s.deleteThread);
  const setActiveView = useAppStore((s) => s.setActiveView);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const normalizedQuery = query.trim().toLowerCase();
  const filteredThreads = threads.filter((thread) =>
    normalizedQuery ? thread.title.toLowerCase().includes(normalizedQuery) : true,
  );

  return (
    <div className="dock-panel__subsection">
      <div className="dock-panel__memory-head">
        <span className="dock-panel__sub-title">{pluralize(threads.length, 'chat')}</span>
        <button
          type="button"
          className="dock-panel__use-btn dock-panel__use-btn--active"
          onClick={() => {
            void startNewChat().then(() => {
              setActiveView('home');
              onSelectThread?.();
            });
          }}
        >
          <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
          New chat
        </button>
      </div>

      {filteredThreads.length === 0 ? (
        <div className="dock-panel__empty">No matching chats.</div>
      ) : (
        filteredThreads.map((thread) => {
          const isActive = thread.id === activeThreadId;
          const isEditing = editingId === thread.id;
          const isConfirmingDelete = confirmDeleteId === thread.id;

          return (
            <div
              key={thread.id}
              className={`dock-panel__item${isActive ? ' dock-panel__item--active' : ''}`}
              role="listitem"
            >
              {isEditing ? (
                <div className="dock-panel__sub-row">
                  <input
                    type="text"
                    className="dock-panel__sub-input"
                    aria-label="Rename chat"
                    value={renameDraft}
                    onChange={(event) => {
                      setRenameDraft(event.target.value);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && renameDraft.trim()) {
                        void renameThread(thread.id, renameDraft.trim());
                        setEditingId(null);
                      } else if (event.key === 'Escape') {
                        setEditingId(null);
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="dock-panel__icon-btn"
                    aria-label="Save chat title"
                    onClick={() => {
                      if (renameDraft.trim()) {
                        void renameThread(thread.id, renameDraft.trim());
                      }
                      setEditingId(null);
                    }}
                  >
                    <Check size={14} strokeWidth={1.75} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="dock-panel__icon-btn"
                    aria-label="Cancel rename"
                    onClick={() => {
                      setEditingId(null);
                    }}
                  >
                    <X size={14} strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </div>
              ) : (
                <div className="dock-panel__item-top">
                  <button
                    type="button"
                    className="rail-chat-row__select"
                    onClick={() => {
                      void selectThread(thread.id).then(() => {
                        const hasMessages = useChatStore.getState().messages.length > 0;
                        setActiveView(hasMessages ? 'chat' : 'home');
                        onSelectThread?.();
                      });
                    }}
                  >
                    <span className="dock-panel__item-name">{thread.title}</span>
                    {isActive && <span className="rail-chat-row__badge">Active</span>}
                  </button>

                  <div className="dock-panel__sub-row">
                    <button
                      type="button"
                      className="dock-panel__icon-btn"
                      aria-label={`Rename ${thread.title}`}
                      title="Rename"
                      onClick={() => {
                        setEditingId(thread.id);
                        setRenameDraft(thread.title);
                        setConfirmDeleteId(null);
                      }}
                    >
                      <Pencil size={14} strokeWidth={1.75} aria-hidden="true" />
                    </button>

                    {isConfirmingDelete ? (
                      <>
                        <button
                          type="button"
                          className="dock-panel__use-btn dock-panel__use-btn--active"
                          onClick={() => {
                            void deleteThread(thread.id);
                            setConfirmDeleteId(null);
                          }}
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          className="dock-panel__use-btn"
                          onClick={() => {
                            setConfirmDeleteId(null);
                          }}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="dock-panel__icon-btn"
                        aria-label={`Delete ${thread.title}`}
                        title="Delete"
                        onClick={() => {
                          setConfirmDeleteId(thread.id);
                        }}
                      >
                        <Trash2 size={14} strokeWidth={1.75} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}

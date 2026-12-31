import { MessageSquare, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import { useChatStore } from '../chat';
import { useAppStore } from '../store';
import { EmptyState } from '../ui';
import './SearchChatsModal.css';

export function SearchChatsModal(): ReactElement | null {
  const isOpen = useAppStore((s) => s.isSearchChatsOpen);
  const setOpen = useAppStore((s) => s.setSearchChatsOpen);
  const setActiveView = useAppStore((s) => s.setActiveView);

  const threads = useChatStore((s) => s.threads);
  const selectThread = useChatStore((s) => s.selectThread);

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const filteredThreads = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return threads;
    }
    return threads.filter((t) => t.title.toLowerCase().includes(q));
  }, [query, threads]);

  useEffect(() => {
    if (isOpen) {
      previousFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setQuery('');
      setSelectedIndex(0);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    } else if (previousFocusRef.current) {
      previousFocusRef.current.focus();
      previousFocusRef.current = null;
    }
  }, [isOpen]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  if (!isOpen) {
    return null;
  }

  const handleOpenThread = async (threadId: string): Promise<void> => {
    previousFocusRef.current = null;
    await selectThread(threadId);
    setActiveView('chat');
    setOpen(false);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      return;
    }
    if (filteredThreads.length === 0) {
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setSelectedIndex((prev) => (prev + 1) % filteredThreads.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setSelectedIndex((prev) => (prev - 1 + filteredThreads.length) % filteredThreads.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      const target = filteredThreads[selectedIndex];
      if (target) {
        void handleOpenThread(target.id);
      }
    }
  };

  return (
    <div
      className="search-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          setOpen(false);
        }
      }}
      onKeyDown={handleKeyDown}
    >
      <section
        className="search-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Search chats"
      >
        <div className="search-modal__input-row">
          <Search size={16} strokeWidth={1.75} className="search-modal__icon" aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            className="search-modal__input"
            placeholder="Search chats by title..."
            aria-label="Search chats by title"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
            }}
          />
          <button
            type="button"
            className="search-modal__close"
            aria-label="Close search"
            onClick={() => {
              setOpen(false);
            }}
          >
            <X size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        <div className="search-modal__list" role="listbox" aria-label="Matching chats">
          {filteredThreads.length === 0 ? (
            <EmptyState
              title={threads.length === 0 ? 'No chats yet' : 'No chats match your search'}
              description={
                threads.length === 0
                  ? 'Start a conversation from Home.'
                  : 'Try a different search term.'
              }
            />
          ) : (
            filteredThreads.map((thread, index) => {
              const isSelected = index === selectedIndex;
              return (
                <button
                  key={thread.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`search-modal__item${isSelected ? ' search-modal__item--selected' : ''}`}
                  onMouseEnter={() => {
                    setSelectedIndex(index);
                  }}
                  onClick={() => {
                    void handleOpenThread(thread.id);
                  }}
                >
                  <MessageSquare size={15} strokeWidth={1.75} aria-hidden="true" />
                  <span className="search-modal__item-title">{thread.title}</span>
                </button>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}

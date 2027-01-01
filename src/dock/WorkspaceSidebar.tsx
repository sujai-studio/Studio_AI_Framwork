import {
  Bot,
  Cpu,
  Database,
  FileText,
  MessageSquare,
  Plus,
  Settings,
  User,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { listMemories, type ChatThreadRecord } from '../adapters';
import { resolveActiveProviderModel, useChatStore } from '../chat';
import { useAgentStore, useRegistryStore } from '../registry';
import { useAppStore } from '../store';
import { EmptyState } from '../ui';
import './WorkspaceSidebar.css';

type WorkspaceSection = 'agents' | 'tools' | 'models' | 'memory';

interface WorkspaceNavItem {
  readonly id: WorkspaceSection;
  readonly label: string;
  readonly icon: LucideIcon;
  readonly meta: string;
}

function formatRelativeTime(timestampMs: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 60) {
    return `${String(Math.max(1, diffSec))}s`;
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return `${String(diffMin)}m`;
  }
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) {
    return `${String(diffHr)}h`;
  }
  const diffDays = Math.floor(diffHr / 24);
  return `${String(diffDays)}d`;
}

function groupThreadsByDate(threads: readonly ChatThreadRecord[]): {
  today: ChatThreadRecord[];
  yesterday: ChatThreadRecord[];
  earlier: ChatThreadRecord[];
} {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;

  const today: ChatThreadRecord[] = [];
  const yesterday: ChatThreadRecord[] = [];
  const earlier: ChatThreadRecord[] = [];

  for (const thread of threads) {
    const ts = thread.updated_at;
    if (ts >= startOfToday) {
      today.push(thread);
    } else if (ts >= startOfYesterday) {
      yesterday.push(thread);
    } else {
      earlier.push(thread);
    }
  }

  return { today, yesterday, earlier };
}

export function WorkspaceSidebar(): ReactElement | null {
  const isSidebarOpen = useAppStore((s) => s.isSidebarOpen);
  const setSidebarOpen = useAppStore((s) => s.setSidebarOpen);
  const activeScreen = useAppStore((s) => s.activeScreen);
  const setActiveScreen = useAppStore((s) => s.setActiveScreen);
  const memoryVersion = useAppStore((s) => s.memoryVersion);
  const userName = useAppStore((s) => s.userName);

  const threads = useChatStore((s) => s.threads);
  const activeThreadId = useChatStore((s) => s.activeThreadId);
  const selectThread = useChatStore((s) => s.selectThread);
  const startNewChat = useChatStore((s) => s.startNewChat);
  const preferredModel = useChatStore((s) => s.activeModel);
  const isStreaming = useChatStore((s) => s.isStreaming);

  const agents = useAgentStore((s) => s.agents);
  const manifests = useRegistryStore((s) => s.manifests);
  const providerModels = useRegistryStore((s) => s.providerModels);

  const [memoryCount, setMemoryCount] = useState<number>(0);

  useEffect(() => {
    void listMemories()
      .then((rows) => {
        setMemoryCount(rows.length);
      })
      .catch(() => undefined);
  }, [activeScreen, memoryVersion]);

  const activeAgentForModel = useAgentStore(
    (s) => s.agents.find((a) => a.id === s.activeAgentId) ?? s.agents[0],
  );
  const activeModel = useMemo(
    () => resolveActiveProviderModel(activeAgentForModel?.model ?? preferredModel),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [providerModels, activeAgentForModel?.model, preferredModel],
  );

  const enabledToolsCount = useMemo(
    () => manifests.filter((m) => m.type === 'tools' && m.enabled && !m.comingSoon).length,
    [manifests],
  );

  const groupedThreads = useMemo(() => groupThreadsByDate(threads), [threads]);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }
    const handleResize = (): void => {
      if (window.innerWidth < 960 && useAppStore.getState().isSidebarOpen) {
        setSidebarOpen(false);
      }
    };
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
    };
  }, [setSidebarOpen]);

  useEffect(() => {
    if (!isSidebarOpen || typeof window === 'undefined') {
      return undefined;
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && window.innerWidth < 960) {
        setSidebarOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isSidebarOpen, setSidebarOpen]);

  if (!isSidebarOpen) {
    return null;
  }

  const closeIfNarrow = (): void => {
    if (typeof window !== 'undefined' && window.innerWidth < 960) {
      setSidebarOpen(false);
    }
  };

  const handleOpenThread = (threadId: string): void => {
    void selectThread(threadId).then(() => {
      setActiveScreen('conversation');
      closeIfNarrow();
    });
  };

  const handleNewChat = (): void => {
    void startNewChat().then(() => {
      setActiveScreen('start');
      closeIfNarrow();
    });
  };

  const workspaceNav: readonly WorkspaceNavItem[] = [
    { id: 'agents', label: 'Agents', icon: Bot, meta: String(agents.length) },
    { id: 'tools', label: 'Tools', icon: Wrench, meta: String(enabledToolsCount) },
    {
      id: 'models',
      label: 'Models',
      icon: Cpu,
      meta: activeModel ? (activeModel.isLocal ? 'Local' : 'Cloud') : 'Offline',
    },
    { id: 'memory', label: 'Memory', icon: Database, meta: String(memoryCount) },
  ];

  const profileInitial = userName.trim().charAt(0).toUpperCase();

  const renderThreadGroup = (
    label: string,
    items: readonly ChatThreadRecord[],
  ): ReactElement | null => {
    if (items.length === 0) {
      return null;
    }
    return (
      <div className="v2-sidebar__group">
        <div className="v2-sidebar__group-label">{label}</div>
        {items.map((thread) => {
          const isCurrent =
            thread.id === activeThreadId &&
            (activeScreen === 'conversation' || activeScreen === 'start');
          return (
            <button
              key={thread.id}
              type="button"
              className={`v2-sidebar__thread${isCurrent ? ' v2-sidebar__thread--active' : ''}`}
              onClick={() => {
                handleOpenThread(thread.id);
              }}
            >
              {thread.title.toLowerCase().includes('note') ||
              thread.title.toLowerCase().includes('file') ? (
                <FileText
                  size={14}
                  strokeWidth={1.75}
                  className="v2-sidebar__item-icon"
                  aria-hidden="true"
                />
              ) : (
                <MessageSquare
                  size={14}
                  strokeWidth={1.75}
                  className="v2-sidebar__item-icon"
                  aria-hidden="true"
                />
              )}
              <span className="v2-sidebar__thread-title">{thread.title}</span>
              <span className="v2-sidebar__thread-time">
                {formatRelativeTime(thread.updated_at)}
              </span>
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <>
      <div
        className="v2-sidebar-backdrop"
        aria-hidden="true"
        onClick={() => {
          setSidebarOpen(false);
        }}
      />
      <aside id="app-sidebar" className="v2-sidebar" aria-label="Workspace sidebar">
        <div className="v2-sidebar__top">
          <button type="button" className="v2-sidebar__new-btn" onClick={handleNewChat}>
            <span className="v2-sidebar__new-label">
              <Plus size={15} strokeWidth={2} aria-hidden="true" />
              <span>New chat</span>
            </span>
            <span className="v2-sidebar__shortcut">Ctrl N</span>
          </button>
        </div>

        <div className="v2-sidebar__scroll">
          {threads.length === 0 ? (
            <EmptyState title="No chats yet" />
          ) : (
            <>
              {renderThreadGroup('Today', groupedThreads.today)}
              {renderThreadGroup('Yesterday', groupedThreads.yesterday)}
              {renderThreadGroup('Earlier', groupedThreads.earlier)}
            </>
          )}

          <div className="v2-sidebar__divider" />

          <nav className="v2-sidebar__group" aria-label="Workspace sections">
            <div className="v2-sidebar__group-label">Workspace</div>
            {workspaceNav.map((item) => {
              const Icon = item.icon;
              const isActive = activeScreen === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`v2-sidebar__nav-item${isActive ? ' v2-sidebar__nav-item--active' : ''}`}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => {
                    setActiveScreen(item.id);
                    closeIfNarrow();
                  }}
                >
                  <span className="v2-sidebar__nav-left">
                    <Icon size={15} strokeWidth={1.75} aria-hidden="true" />
                    <span>{item.label}</span>
                  </span>
                  <span className="v2-sidebar__nav-meta">{item.meta}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="v2-sidebar__footer">
          <button
            type="button"
            className="v2-sidebar__model-pill"
            onClick={() => {
              setActiveScreen('models');
              closeIfNarrow();
            }}
          >
            <span className="v2-sidebar__model-name">
              <Cpu size={14} strokeWidth={1.75} aria-hidden="true" />
              <span>{activeModel ? activeModel.name : 'No model'}</span>
            </span>
            <span className="v2-sidebar__model-status">
              {isStreaming ? 'Working' : activeModel ? 'Ready' : 'Offline'}
            </span>
          </button>

          <div className="v2-sidebar__profile-row">
            <div className="v2-sidebar__profile-info">
              <span className="v2-sidebar__avatar" aria-hidden="true">
                {profileInitial || <User size={14} strokeWidth={1.75} />}
              </span>
              <div className="v2-sidebar__profile-text">
                <span className="v2-sidebar__profile-name">{userName.trim() || 'Local user'}</span>
                <span className="v2-sidebar__profile-sub">Local workspace</span>
              </div>
            </div>

            <button
              type="button"
              className={`v2-sidebar__settings-btn${activeScreen === 'settings' ? ' v2-sidebar__settings-btn--active' : ''}`}
              aria-label="Settings"
              aria-current={activeScreen === 'settings' ? 'page' : undefined}
              title="Settings"
              onClick={() => {
                setActiveScreen('settings');
                closeIfNarrow();
              }}
            >
              <Settings size={16} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}

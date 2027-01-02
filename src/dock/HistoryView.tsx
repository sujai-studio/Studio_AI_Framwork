import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Info,
  ShieldAlert,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import {
  auditClear,
  auditExport,
  auditList,
  auditSetRetention,
  type AuditEventRecord,
  type AuditListResponse,
  type RetentionDays,
} from '../adapters';
import { useChatStore } from '../chat';
import { useAppStore } from '../store';
import { EmptyState, StatusBanner, pushToast } from '../ui';
import './HistoryView.css';

function formatBytes(bytes: number | null): string {
  if (bytes === null || bytes === 0) {
    return '0 B';
  }
  if (bytes < 1024) {
    return `${String(bytes)} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDateHeading(tsMs: number): { key: string; label: string } {
  const date = new Date(tsMs);
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startYesterday = startToday - 86_400_000;
  const formatted = date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  if (tsMs >= startToday) {
    return { key: 'today', label: `Today — ${formatted}` };
  }
  if (tsMs >= startYesterday) {
    return { key: 'yesterday', label: `Yesterday — ${formatted}` };
  }
  return { key: formatted, label: formatted };
}

function formatActorLabel(actor: string): string {
  switch (actor) {
    case 'user_approved':
      return 'User approved';
    case 'user_denied':
      return 'User denied';
    case 'user_direct':
      return 'User direct';
    case 'policy_blocked':
      return 'Policy blocked';
    default:
      return 'Automatic';
  }
}

export function HistoryView(): ReactElement {
  const [data, setData] = useState<AuditListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const [search, setSearch] = useState('');
  const [dateRange, setDateRange] = useState('all');
  const [threadId, setThreadId] = useState('all');
  const [model, setModel] = useState('all');
  const [category, setCategory] = useState('all');

  const selectThread = useChatStore((s) => s.selectThread);
  const setActiveScreen = useAppStore((s) => s.setActiveScreen);

  const loadHistory = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const trimmedSearch = search.trim();
      const res = await auditList({
        ...(trimmedSearch ? { search: trimmedSearch } : {}),
        dateRange,
        threadId,
        model,
        category,
        limit: 500,
      });
      setData(res);
      setSelectedId((prev) => {
        if (prev !== null && res.items.some((item) => item.id === prev)) {
          return prev;
        }
        return res.items[0]?.id ?? null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load event history.');
    } finally {
      setLoading(false);
    }
  }, [category, dateRange, model, search, threadId]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const groupedEvents = useMemo(() => {
    const groups: { key: string; label: string; items: AuditEventRecord[] }[] = [];
    const items = data?.items ?? [];
    for (const item of items) {
      const heading = formatDateHeading(item.timestampMs);
      const existing = groups.find((g) => g.key === heading.key);
      if (existing) {
        existing.items.push(item);
      } else {
        groups.push({ key: heading.key, label: heading.label, items: [item] });
      }
    }
    return groups;
  }, [data?.items]);

  const selectedEvent = useMemo(
    () => (data?.items ?? []).find((item) => item.id === selectedId) ?? null,
    [data?.items, selectedId],
  );

  const handleRetentionChange = async (days: RetentionDays): Promise<void> => {
    try {
      await auditSetRetention(days);
      pushToast({ variant: 'success', message: `History retention set to ${String(days)} days` });
      await loadHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update retention policy.');
    }
  };

  const handleExport = async (format: 'json' | 'csv'): Promise<void> => {
    try {
      const savedName = await auditExport(format);
      if (savedName) {
        pushToast({ variant: 'success', message: `Exported event log to ${savedName}` });
        await loadHistory();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to export event log.');
    }
  };

  const handleConfirmClear = async (): Promise<void> => {
    try {
      await auditClear();
      setConfirmClear(false);
      setSelectedId(null);
      pushToast({ variant: 'success', message: 'All history events cleared' });
      await loadHistory();
    } catch (err) {
      setConfirmClear(false);
      setError(err instanceof Error ? err.message : 'Failed to clear history.');
    }
  };

  const handleOpenChat = (targetThreadId: string): void => {
    void selectThread(targetThreadId).then(() => {
      setActiveScreen('conversation');
    });
  };

  const meta = data?.meta;
  const recordingDateLabel = meta
    ? new Date(meta.recordingStartedAt).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : '';

  return (
    <section className="v2-audit-page" aria-label="History">
      <header className="v2-audit-header">
        <div>
          <h1 className="v2-page__title">History</h1>
          <p className="v2-page__subtitle">
            Local record of model requests, approvals, denials, errors, file actions, and network
            destinations.
          </p>
        </div>

        <div className="v2-audit-header__actions">
          <select
            className="v2-audit-select"
            aria-label="History retention"
            value={String(meta?.retentionDays ?? 90)}
            onChange={(event) => {
              const next = Number.parseInt(event.target.value, 10);
              if (next === 7 || next === 30 || next === 90) {
                void handleRetentionChange(next);
              }
            }}
          >
            <option value="7">Keep 7 days</option>
            <option value="30">Keep 30 days</option>
            <option value="90">Keep 90 days</option>
          </select>

          <button
            type="button"
            className="v2-audit-btn"
            onClick={() => {
              void handleExport('json');
            }}
          >
            <Download size={14} strokeWidth={1.75} aria-hidden="true" />
            <span>Export JSON</span>
          </button>

          <button
            type="button"
            className="v2-audit-btn"
            onClick={() => {
              void handleExport('csv');
            }}
          >
            <Download size={14} strokeWidth={1.75} aria-hidden="true" />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            className="v2-audit-btn v2-audit-btn--danger"
            disabled={(meta?.totalEvents ?? 0) === 0}
            onClick={() => {
              setConfirmClear(true);
            }}
          >
            <Trash2 size={14} strokeWidth={1.75} aria-hidden="true" />
            <span>Clear</span>
          </button>
        </div>
      </header>

      <div className="v2-audit-notice" role="note">
        <Info size={15} strokeWidth={1.75} aria-hidden="true" />
        <span>
          Earlier activity before this update wasn&apos;t recorded
          {recordingDateLabel ? ` (recording began ${recordingDateLabel})` : ''}. Cloud
          providers&apos; internal handling of data sent to them isn&apos;t visible to Studio AI.
          API keys, passwords, cookie values, prompts, and file contents are never stored.
        </span>
      </div>

      {meta && meta.prunedTotal > 0 && (
        <StatusBanner
          variant="info"
          message={`${String(meta.prunedTotal)} older event${meta.prunedTotal === 1 ? ' was' : 's were'} removed automatically under your ${String(meta.retentionDays)}-day / ${meta.maxEvents.toLocaleString()}-event retention policy.`}
        />
      )}

      {error && (
        <StatusBanner
          variant="error"
          message={error}
          actionLabel="Retry"
          onAction={() => {
            void loadHistory();
          }}
        />
      )}

      {confirmClear && (
        <div className="v2-audit-confirm" role="alertdialog" aria-label="Clear history confirm">
          <span>
            Clear all {String(meta?.totalEvents ?? 0)} recorded events from this device? This cannot
            be undone.
          </span>
          <div className="v2-audit-confirm__actions">
            <button
              type="button"
              className="v2-audit-btn"
              onClick={() => {
                setConfirmClear(false);
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="v2-audit-btn v2-audit-btn--danger-solid"
              onClick={() => {
                void handleConfirmClear();
              }}
            >
              Confirm clear
            </button>
          </div>
        </div>
      )}

      <div className="v2-audit-filters" role="search" aria-label="Filter history">
        <input
          type="search"
          className="v2-audit-input"
          placeholder="Search chat, file, host, model..."
          aria-label="Search history"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
          }}
        />

        <select
          className="v2-audit-select"
          aria-label="Filter by date"
          value={dateRange}
          onChange={(event) => {
            setDateRange(event.target.value);
          }}
        >
          <option value="all">All dates</option>
          <option value="today">Last 24 hours</option>
          <option value="7d">Last 7 days</option>
          <option value="30d">Last 30 days</option>
          <option value="90d">Last 90 days</option>
        </select>

        <select
          className="v2-audit-select"
          aria-label="Filter by chat"
          value={threadId}
          onChange={(event) => {
            setThreadId(event.target.value);
          }}
        >
          <option value="all">All chats</option>
          {(data?.availableChats ?? []).map((chat) => (
            <option key={chat.id} value={chat.id}>
              {chat.title}
            </option>
          ))}
          <option value="__deleted__">Deleted chat</option>
        </select>

        <select
          className="v2-audit-select"
          aria-label="Filter by model"
          value={model}
          onChange={(event) => {
            setModel(event.target.value);
          }}
        >
          <option value="all">All models</option>
          {(data?.availableModels ?? []).map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>

        <select
          className="v2-audit-select"
          aria-label="Filter by event type"
          value={category}
          onChange={(event) => {
            setCategory(event.target.value);
          }}
        >
          <option value="all">All event types</option>
          <option value="model">Model requests</option>
          <option value="approval">Approvals &amp; denials</option>
          <option value="file">File actions</option>
          <option value="network">Network destinations</option>
          <option value="browser">Browser actions</option>
          <option value="memory">Memory actions</option>
          <option value="security">Security &amp; cookies</option>
        </select>
      </div>

      {loading && !data ? (
        <div className="v2-audit-notice">Loading local history...</div>
      ) : groupedEvents.length === 0 ? (
        <EmptyState
          title="No recorded events yet"
          description="Model requests, approvals, denials, errors, file actions, and network requests made from now on will appear here."
        />
      ) : (
        <div className="v2-audit-split">
          <div className="v2-audit-timeline" aria-label="Event timeline">
            {groupedEvents.map((group) => (
              <div key={group.key} className="v2-audit-day-group">
                <div className="v2-audit-day-label">{group.label}</div>
                {group.items.map((item) => {
                  const isOk = item.status === 'success';
                  const StatusIcon =
                    item.status === 'success'
                      ? CheckCircle2
                      : item.status === 'blocked'
                        ? ShieldAlert
                        : item.status === 'denied'
                          ? XCircle
                          : AlertTriangle;
                  const chatLabel = item.threadDeleted
                    ? 'Deleted chat'
                    : (item.threadTitle ?? item.eventType);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`v2-audit-card${selectedId === item.id ? ' v2-audit-card--active' : ''}`}
                      onClick={() => {
                        setSelectedId(item.id);
                      }}
                    >
                      <div className="v2-audit-card__top">
                        <span className="v2-audit-card__title">
                          <StatusIcon
                            size={14}
                            strokeWidth={1.75}
                            className={isOk ? 'v2-audit-icon-ok' : 'v2-audit-icon-err'}
                            aria-hidden="true"
                          />
                          <span>{chatLabel}</span>
                        </span>
                        <span className="v2-audit-card__time">
                          {new Date(item.timestampMs).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <div className="v2-audit-card__summary">{item.summary}</div>
                      <div className="v2-audit-card__badges">
                        <span className="v2-audit-pill">{item.eventType}</span>
                        {item.model && (
                          <span className="v2-audit-pill">
                            {item.model} · {item.isLocal ? 'Local' : 'Cloud'}
                          </span>
                        )}
                        {item.destinationHost && (
                          <span className="v2-audit-pill">{item.destinationHost}</span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>

          {selectedEvent && (
            <aside className="v2-audit-detail" aria-label="Event details">
              <div className="v2-audit-detail__head">
                <div>
                  <h2 className="v2-audit-detail__title">{selectedEvent.eventType}</h2>
                  <p className="v2-audit-detail__sub">
                    {new Date(selectedEvent.timestampMs).toLocaleString()}
                  </p>
                </div>
                <span
                  className={`v2-audit-pill ${selectedEvent.status === 'success' ? 'v2-audit-pill--success' : 'v2-audit-pill--error'}`}
                >
                  {selectedEvent.status}
                </span>
              </div>

              <div className="v2-audit-summary-box">{selectedEvent.summary}</div>

              <div className="v2-audit-kv-grid">
                <div className="v2-audit-kv">
                  <span className="v2-audit-kv__label">Actor</span>
                  <span className="v2-audit-kv__value">
                    {formatActorLabel(selectedEvent.actor)}
                  </span>
                </div>

                <div className="v2-audit-kv">
                  <span className="v2-audit-kv__label">Chat</span>
                  {selectedEvent.threadDeleted ? (
                    <span className="v2-audit-kv__value">Deleted chat</span>
                  ) : selectedEvent.threadId && selectedEvent.threadTitle ? (
                    <button
                      type="button"
                      className="v2-audit-link-btn"
                      onClick={() => {
                        if (selectedEvent.threadId) {
                          handleOpenChat(selectedEvent.threadId);
                        }
                      }}
                    >
                      {selectedEvent.threadTitle}
                    </button>
                  ) : (
                    <span className="v2-audit-kv__value">—</span>
                  )}
                </div>

                <div className="v2-audit-kv">
                  <span className="v2-audit-kv__label">Model</span>
                  <span className="v2-audit-kv__value">
                    {selectedEvent.model
                      ? `${selectedEvent.model} (${selectedEvent.isLocal ? 'Local' : 'Cloud'})`
                      : '—'}
                  </span>
                </div>

                <div className="v2-audit-kv">
                  <span className="v2-audit-kv__label">Destination</span>
                  <span className="v2-audit-kv__value">
                    {selectedEvent.destinationHost ?? 'Local device'}
                  </span>
                </div>

                <div className="v2-audit-kv">
                  <span className="v2-audit-kv__label">Relative path</span>
                  <span className="v2-audit-kv__value">{selectedEvent.targetPath ?? '—'}</span>
                </div>

                <div className="v2-audit-kv">
                  <span className="v2-audit-kv__label">Data transferred</span>
                  <span className="v2-audit-kv__value">
                    Sent {formatBytes(selectedEvent.bytesSent)} · Recv{' '}
                    {formatBytes(selectedEvent.bytesReceived)}
                  </span>
                </div>

                {selectedEvent.durationMs !== null && (
                  <div className="v2-audit-kv">
                    <span className="v2-audit-kv__label">Duration</span>
                    <span className="v2-audit-kv__value">
                      {String(selectedEvent.durationMs)} ms
                    </span>
                  </div>
                )}

                {selectedEvent.errorCode && (
                  <div className="v2-audit-kv">
                    <span className="v2-audit-kv__label">Error code</span>
                    <span className="v2-audit-kv__value">{selectedEvent.errorCode}</span>
                  </div>
                )}
              </div>
            </aside>
          )}
        </div>
      )}
    </section>
  );
}

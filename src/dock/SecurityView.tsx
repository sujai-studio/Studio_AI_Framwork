import {
  CheckCircle2,
  Download,
  Info,
  ShieldAlert,
  ShieldOff,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import {
  auditClear,
  auditExport,
  auditList,
  auditRecordUiDecision,
  auditSecuritySummary,
  browserClearCookies,
  browserClose,
  browserDeleteCookie,
  browserListCookies,
  clearAllowedFolder,
  getAllowedFolder,
  type AuditEventRecord,
  type BrowserCookieInfo,
  type SecuritySummary,
} from '../adapters';
import { useRegistryStore } from '../registry';
import { useAppStore } from '../store';
import { StatusBanner, pushToast } from '../ui';
import './HistoryView.css';
import './SecurityView.css';

function formatBytes(bytes: number): string {
  if (bytes === 0) {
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

function formatCookieExpiry(cookie: BrowserCookieInfo): string {
  if (cookie.session || !cookie.expiresMs) {
    return 'Session';
  }
  return new Date(cookie.expiresMs).toLocaleDateString();
}

export function SecurityView(): ReactElement {
  const [summary, setSummary] = useState<SecuritySummary | null>(null);
  const [logs, setLogs] = useState<AuditEventRecord[]>([]);
  const [actorFilter, setActorFilter] = useState('all');
  const [cookies, setCookies] = useState<BrowserCookieInfo[]>([]);
  const [profileExists, setProfileExists] = useState(false);
  const [browserRunning, setBrowserRunning] = useState(false);
  const [allowedFolder, setAllowedFolder] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [confirmRevokeAll, setConfirmRevokeAll] = useState(false);
  const [confirmClearLogs, setConfirmClearLogs] = useState(false);

  const manifests = useRegistryStore((s) => s.manifests);
  const setManifestEnabled = useRegistryStore((s) => s.setManifestEnabled);
  const providers = useRegistryStore((s) => s.providers);

  const cloudConsentByProvider = useAppStore((s) => s.cloudConsentByProvider);
  const revokeCloudConsent = useAppStore((s) => s.revokeCloudConsent);
  const revokeAllCloudConsents = useAppStore((s) => s.revokeAllCloudConsents);

  const loadAll = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const [sec, logRes, cookieRes, folder] = await Promise.all([
        auditSecuritySummary(),
        auditList({ actor: actorFilter, limit: 100 }),
        browserListCookies(),
        getAllowedFolder().catch(() => null),
      ]);
      setSummary(sec);
      setLogs(logRes.items);
      setCookies(cookieRes.cookies);
      setProfileExists(cookieRes.profileExists);
      setBrowserRunning(cookieRes.browserRunning);
      setAllowedFolder(folder);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load security overview.');
    } finally {
      setLoading(false);
    }
  }, [actorFilter]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const localDestCount = useMemo(
    () => (summary?.destinations ?? []).filter((d) => d.isLocal).length,
    [summary?.destinations],
  );
  const cloudDestCount = useMemo(
    () => (summary?.destinations ?? []).filter((d) => !d.isLocal).length,
    [summary?.destinations],
  );

  const consentedProviders = useMemo(
    () => providers.filter((p) => !p.isLocal && cloudConsentByProvider[p.id]),
    [cloudConsentByProvider, providers],
  );

  const permissionItems = useMemo(() => {
    const ids = [
      'tool.workspace-files',
      'tool.web-search',
      'tool.chrome-browser',
      'tool.browser-agent',
      'memory.sqlite',
    ];
    return ids
      .map((id) => manifests.find((m) => m.id === id))
      .filter((m): m is NonNullable<typeof m> => Boolean(m));
  }, [manifests]);

  const handleRevokeProviderConsent = async (providerId: string, name: string): Promise<void> => {
    revokeCloudConsent(providerId);
    await auditRecordUiDecision({
      eventType: 'consent.cloud_revoked',
      toolOrProvider: name,
      isLocal: false,
    });
    pushToast({ variant: 'success', message: `Revoked cloud consent for ${name}` });
    await loadAll();
  };

  const handleRevokeAll = async (): Promise<void> => {
    try {
      revokeAllCloudConsents();
      for (const id of [
        'tool.workspace-files',
        'tool.web-search',
        'tool.chrome-browser',
        'tool.browser-agent',
      ]) {
        setManifestEnabled(id, false);
      }
      await browserClose().catch(() => undefined);
      await browserClearCookies().catch(() => undefined);
      await clearAllowedFolder().catch(() => undefined);
      await auditRecordUiDecision({
        eventType: 'consent.all_revoked',
        toolOrProvider: 'all',
      });
      setConfirmRevokeAll(false);
      pushToast({
        variant: 'success',
        message: 'Revoked cloud consents, tool access, folder link, and browser cookies',
      });
      await loadAll();
    } catch (err) {
      setConfirmRevokeAll(false);
      setError(err instanceof Error ? err.message : 'Failed to revoke permissions.');
    }
  };

  const handleDeleteCookie = async (cookie: BrowserCookieInfo): Promise<void> => {
    try {
      await browserDeleteCookie(cookie.name, cookie.domain, cookie.path);
      pushToast({ variant: 'success', message: `Deleted cookie ${cookie.name}` });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete cookie.');
    }
  };

  const handleClearAllCookies = async (): Promise<void> => {
    try {
      await browserClearCookies();
      pushToast({ variant: 'success', message: 'Cleared isolated browser cookies' });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clear cookies.');
    }
  };

  const handleClearLogs = async (): Promise<void> => {
    try {
      await auditClear();
      setConfirmClearLogs(false);
      pushToast({ variant: 'success', message: 'Event log cleared' });
      await loadAll();
    } catch (err) {
      setConfirmClearLogs(false);
      setError(err instanceof Error ? err.message : 'Failed to clear event log.');
    }
  };

  const handleExportLogs = async (format: 'json' | 'csv'): Promise<void> => {
    try {
      const saved = await auditExport(format);
      if (saved) {
        pushToast({ variant: 'success', message: `Exported log to ${saved}` });
        await loadAll();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to export event log.');
    }
  };

  const blockedCount = summary?.blockedAndErrorCount ?? 0;

  return (
    <section className="v2-audit-page" aria-label="Security">
      <header className="v2-audit-header">
        <div>
          <h1 className="v2-page__title">Security</h1>
          <p className="v2-page__subtitle">
            Review network destinations, model data sharing, workspace permissions, isolated browser
            cookies, and backend actions.
          </p>
        </div>

        <div className="v2-audit-header__actions">
          <button
            type="button"
            className="v2-audit-btn v2-audit-btn--danger"
            onClick={() => {
              setConfirmRevokeAll(true);
            }}
          >
            <ShieldOff size={14} strokeWidth={1.75} aria-hidden="true" />
            <span>Revoke all</span>
          </button>

          <button
            type="button"
            className="v2-audit-btn"
            onClick={() => {
              setConfirmClearLogs(true);
            }}
          >
            <Trash2 size={14} strokeWidth={1.75} aria-hidden="true" />
            <span>Clear logs</span>
          </button>
        </div>
      </header>

      <div className="v2-audit-notice" role="note">
        <Info size={15} strokeWidth={1.75} aria-hidden="true" />
        <span>
          Earlier activity before this update wasn&apos;t recorded. Cloud providers&apos; internal
          handling of data sent to them isn&apos;t visible to Studio AI. API keys, passwords, cookie
          values, prompts, and file contents are never stored or displayed.
        </span>
      </div>

      {summary && summary.meta.prunedTotal > 0 && (
        <StatusBanner
          variant="info"
          message={`${String(summary.meta.prunedTotal)} older event${summary.meta.prunedTotal === 1 ? ' was' : 's were'} removed automatically under your ${String(summary.meta.retentionDays)}-day / ${summary.meta.maxEvents.toLocaleString()}-event retention policy.`}
        />
      )}

      {error && (
        <StatusBanner
          variant="error"
          message={error}
          actionLabel="Retry"
          onAction={() => {
            void loadAll();
          }}
        />
      )}

      {confirmRevokeAll && (
        <div className="v2-audit-confirm" role="alertdialog" aria-label="Revoke all confirm">
          <span>
            Revoke all cloud consents, disable folder/search/browser tools, disconnect your folder,
            close the isolated browser, and clear its cookies?
          </span>
          <div className="v2-audit-confirm__actions">
            <button
              type="button"
              className="v2-audit-btn"
              onClick={() => {
                setConfirmRevokeAll(false);
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="v2-audit-btn v2-audit-btn--danger-solid"
              onClick={() => {
                void handleRevokeAll();
              }}
            >
              Confirm revoke
            </button>
          </div>
        </div>
      )}

      {confirmClearLogs && (
        <div className="v2-audit-confirm" role="alertdialog" aria-label="Clear logs confirm">
          <span>Clear all recorded backend action logs? This cannot be undone.</span>
          <div className="v2-audit-confirm__actions">
            <button
              type="button"
              className="v2-audit-btn"
              onClick={() => {
                setConfirmClearLogs(false);
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="v2-audit-btn v2-audit-btn--danger-solid"
              onClick={() => {
                void handleClearLogs();
              }}
            >
              Confirm clear
            </button>
          </div>
        </div>
      )}

      {/* 1. Status summary */}
      <div className="v2-sec-stats">
        <div className="v2-sec-stat">
          <span className="v2-sec-stat__label">Approval policy</span>
          <span className="v2-sec-stat__value v2-sec-stat__value--ok">Protected</span>
          <span className="v2-sec-stat__sub">Explicit approval per tool action</span>
        </div>

        <div className="v2-sec-stat">
          <span className="v2-sec-stat__label">Destinations seen</span>
          <span className="v2-sec-stat__value">{String(summary?.destinations.length ?? 0)}</span>
          <span className="v2-sec-stat__sub">
            {String(localDestCount)} local · {String(cloudDestCount)} cloud
          </span>
        </div>

        <div className="v2-sec-stat">
          <span className="v2-sec-stat__label">App browser cookies</span>
          <span className="v2-sec-stat__value">{String(cookies.length)} stored</span>
          <span className="v2-sec-stat__sub">
            {browserRunning
              ? 'Isolated browser running'
              : profileExists
                ? 'Isolated profile (closed)'
                : 'Not used yet'}
          </span>
        </div>

        <div className="v2-sec-stat">
          <span className="v2-sec-stat__label">Blocked / denied / errors</span>
          <span
            className={`v2-sec-stat__value${blockedCount > 0 ? ' v2-sec-stat__value--warn' : ''}`}
          >
            {String(blockedCount)} events
          </span>
          <span className="v2-sec-stat__sub">
            Retention: {String(summary?.meta.retentionDays ?? 90)}d /{' '}
            {(summary?.meta.maxEvents ?? 10000).toLocaleString()} max
          </span>
        </div>
      </div>

      {/* 2. Data sent & received by destination */}
      <section className="v2-sec-section" aria-labelledby="sec-dest-title">
        <div className="v2-sec-section__head">
          <h2 id="sec-dest-title" className="v2-sec-section__label">
            Data sent &amp; received by destination
          </h2>
          <span className="v2-audit-card__summary">
            Measured for Studio AI API requests &amp; downloads only (not internal browser
            subresources).
          </span>
        </div>
        <div className="v2-sec-table-wrap">
          <table className="v2-sec-table">
            <thead>
              <tr>
                <th>Destination</th>
                <th>Type</th>
                <th>Requests</th>
                <th>Sent</th>
                <th>Received</th>
                <th>Blocked / Err</th>
              </tr>
            </thead>
            <tbody>
              {(summary?.destinations ?? []).length === 0 ? (
                <tr>
                  <td colSpan={6} className="v2-sec-empty-row">
                    {loading ? 'Loading destinations...' : 'No network destinations recorded yet.'}
                  </td>
                </tr>
              ) : (
                (summary?.destinations ?? []).map((dest) => (
                  <tr key={dest.destinationHost}>
                    <td>{dest.destinationHost}</td>
                    <td>{dest.isLocal ? 'Local' : 'Cloud'}</td>
                    <td>{String(dest.requestCount)}</td>
                    <td>{formatBytes(dest.bytesSent)}</td>
                    <td>{formatBytes(dest.bytesReceived)}</td>
                    <td>{String(dest.blockedCount)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* 3. Shared with each model + 4. Workspace permissions */}
      <div className="v2-sec-grid-2">
        <section className="v2-sec-section" aria-labelledby="sec-models-title">
          <h2 id="sec-models-title" className="v2-sec-section__label">
            Shared with each model
          </h2>
          <div className="v2-sec-list">
            {(summary?.models ?? []).length === 0 && consentedProviders.length === 0 ? (
              <div className="v2-sec-empty-row">No model requests recorded yet.</div>
            ) : (
              <>
                {(summary?.models ?? []).map((m) => (
                  <div key={m.model} className="v2-sec-list__row">
                    <div className="v2-sec-list__info">
                      <span className="v2-sec-list__title">
                        <span>{m.model}</span>
                        <span className="v2-audit-pill">{m.isLocal ? 'Local' : 'Cloud'}</span>
                      </span>
                      <span className="v2-sec-list__desc">
                        {String(m.requestCount)} request{m.requestCount === 1 ? '' : 's'} · Sent{' '}
                        {formatBytes(m.bytesSent)} · Recv {formatBytes(m.bytesReceived)}
                      </span>
                    </div>
                  </div>
                ))}
                {consentedProviders.map((provider) => (
                  <div key={`consent-${provider.id}`} className="v2-sec-list__row">
                    <div className="v2-sec-list__info">
                      <span className="v2-sec-list__title">{provider.name} (Cloud consent)</span>
                      <span className="v2-sec-list__desc">
                        Revoking asks for consent again before the next send.
                      </span>
                    </div>
                    <button
                      type="button"
                      className="v2-audit-btn v2-audit-btn--danger"
                      onClick={() => {
                        void handleRevokeProviderConsent(provider.id, provider.name);
                      }}
                    >
                      Revoke
                    </button>
                  </div>
                ))}
              </>
            )}
          </div>
        </section>

        <section className="v2-sec-section" aria-labelledby="sec-perms-title">
          <h2 id="sec-perms-title" className="v2-sec-section__label">
            Workspace permissions
          </h2>
          <div className="v2-sec-list">
            {permissionItems.map((item) => (
              <div key={item.id} className="v2-sec-list__row">
                <div className="v2-sec-list__info">
                  <span className="v2-sec-list__title">{item.name}</span>
                  <span className="v2-sec-list__desc">
                    {item.id === 'tool.workspace-files'
                      ? allowedFolder
                        ? `Connected folder: ${allowedFolder.split(/[\\/]/).pop() ?? allowedFolder} (approval required)`
                        : 'No folder connected (approval required)'
                      : item.description}
                  </span>
                </div>
                <div className="v2-sec-list__right">
                  <span className={`v2-audit-pill ${item.enabled ? 'v2-audit-pill--success' : ''}`}>
                    {item.enabled ? 'Allowed' : 'Off'}
                  </span>
                  <button
                    type="button"
                    className={`v2-audit-btn${item.enabled ? ' v2-audit-btn--danger' : ''}`}
                    onClick={() => {
                      setManifestEnabled(item.id, !item.enabled);
                    }}
                  >
                    {item.enabled ? 'Revoke' : 'Allow'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* 5. App browser cookies (isolated profile only) */}
      <section className="v2-sec-section" aria-labelledby="sec-cookies-title">
        <div className="v2-sec-section__head">
          <h2 id="sec-cookies-title" className="v2-sec-section__label">
            App browser cookies (isolated profile only)
          </h2>
          <button
            type="button"
            className="v2-audit-btn v2-audit-btn--danger"
            disabled={cookies.length === 0}
            onClick={() => {
              void handleClearAllCookies();
            }}
          >
            Clear all cookies
          </button>
        </div>
        <div className="v2-sec-table-wrap">
          <table className="v2-sec-table">
            <thead>
              <tr>
                <th>Cookie</th>
                <th>Domain</th>
                <th>Flags</th>
                <th>Expires</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {cookies.length === 0 ? (
                <tr>
                  <td colSpan={5} className="v2-sec-empty-row">
                    {profileExists
                      ? '0 cookies stored in Studio AI’s isolated browser profile. Values are never read or logged.'
                      : 'Studio AI’s isolated browser has not been used yet — 0 cookies stored. Your personal browser is not touched.'}
                  </td>
                </tr>
              ) : (
                cookies.map((cookie) => {
                  const flags = [
                    cookie.secure ? 'Secure' : '',
                    cookie.httpOnly ? 'HttpOnly' : '',
                    `SameSite=${cookie.sameSite}`,
                  ]
                    .filter(Boolean)
                    .join(' · ');
                  return (
                    <tr key={`${cookie.domain}|${cookie.path}|${cookie.name}`}>
                      <td>{cookie.name}</td>
                      <td>{cookie.domain}</td>
                      <td>{flags}</td>
                      <td>{formatCookieExpiry(cookie)}</td>
                      <td>
                        <button
                          type="button"
                          className="v2-audit-btn"
                          onClick={() => {
                            void handleDeleteCookie(cookie);
                          }}
                        >
                          Clear
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* 6. Backend action log */}
      <section className="v2-sec-section" aria-labelledby="sec-log-title">
        <div className="v2-sec-section__head">
          <h2 id="sec-log-title" className="v2-sec-section__label">
            Backend action log (including automatic)
          </h2>
          <div className="v2-audit-header__actions">
            <select
              className="v2-audit-select"
              aria-label="Filter action log by actor"
              value={actorFilter}
              onChange={(event) => {
                setActorFilter(event.target.value);
              }}
            >
              <option value="all">All actions</option>
              <option value="user_approved">User approved</option>
              <option value="user_denied">User denied</option>
              <option value="user_direct">User direct</option>
              <option value="automatic">Automatic</option>
              <option value="policy_blocked">Policy blocked</option>
            </select>
            <button
              type="button"
              className="v2-audit-btn"
              onClick={() => {
                void handleExportLogs('json');
              }}
            >
              <Download size={14} strokeWidth={1.75} aria-hidden="true" />
              <span>JSON</span>
            </button>
            <button
              type="button"
              className="v2-audit-btn"
              onClick={() => {
                void handleExportLogs('csv');
              }}
            >
              <Download size={14} strokeWidth={1.75} aria-hidden="true" />
              <span>CSV</span>
            </button>
          </div>
        </div>
        <div className="v2-sec-list">
          {logs.length === 0 ? (
            <div className="v2-sec-empty-row">No backend actions recorded yet.</div>
          ) : (
            logs.map((entry) => {
              const Icon =
                entry.status === 'success'
                  ? CheckCircle2
                  : entry.status === 'blocked'
                    ? ShieldAlert
                    : XCircle;
              return (
                <div key={entry.id} className="v2-sec-log-row">
                  <span className="v2-sec-log-time">
                    {new Date(entry.timestampMs).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })}
                  </span>
                  <span className="v2-audit-pill">{entry.actor}</span>
                  <span className="v2-sec-log-type">{entry.eventType}</span>
                  <span className="v2-sec-log-summary">{entry.summary}</span>
                  <span
                    className={`v2-audit-pill ${entry.status === 'success' ? 'v2-audit-pill--success' : 'v2-audit-pill--error'}`}
                  >
                    <Icon size={12} strokeWidth={1.75} aria-hidden="true" />
                    <span>{entry.status}</span>
                  </span>
                </div>
              );
            })
          )}
        </div>
      </section>
    </section>
  );
}

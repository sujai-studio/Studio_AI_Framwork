import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as adapters from '../adapters';
import { SAMPLE_MANIFESTS, useRegistryStore } from '../registry';
import { useAppStore } from '../store';
import { SecurityView } from './SecurityView';

describe('SecurityView', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useRegistryStore.setState({
      manifests: SAMPLE_MANIFESTS.map((m) => ({ ...m })),
      providers: [
        {
          id: 'openai-1',
          name: 'OpenAI',
          preset: 'openai',
          kind: 'openai-compat',
          baseUrl: 'https://api.openai.com/v1',
          isLocal: false,
          enabled: true,
          hasKey: true,
        },
      ],
    });
    useAppStore.setState({
      activeScreen: 'security',
      cloudConsentByProvider: { 'openai-1': true },
    });
  });

  it('shows real destinations, isolated cookies without values, honesty notices, and wires revoke/clear actions', async () => {
    vi.spyOn(adapters, 'auditSecuritySummary').mockResolvedValue({
      meta: {
        retentionDays: 90,
        maxEvents: 10000,
        recordingStartedAt: Date.now(),
        lastPrunedAt: null,
        lastPrunedCount: 0,
        prunedTotal: 0,
        totalEvents: 2,
      },
      blockedAndErrorCount: 1,
      destinations: [
        {
          destinationHost: 'api.openai.com',
          isLocal: false,
          requestCount: 1,
          bytesSent: 512,
          bytesReceived: 1024,
          blockedCount: 0,
          lastSeenMs: Date.now(),
        },
      ],
      models: [
        {
          model: 'gpt-4o',
          isLocal: false,
          requestCount: 1,
          bytesSent: 512,
          bytesReceived: 1024,
          lastSeenMs: Date.now(),
        },
      ],
    });
    vi.spyOn(adapters, 'auditList').mockResolvedValue({
      items: [
        {
          id: 1,
          timestampMs: Date.now(),
          category: 'network',
          eventType: 'network.blocked',
          actor: 'policy_blocked',
          status: 'blocked',
          threadId: null,
          threadTitle: null,
          threadDeleted: false,
          model: null,
          isLocal: false,
          destinationHost: '127.0.0.1:8080',
          targetPath: null,
          bytesSent: 0,
          bytesReceived: 0,
          durationMs: null,
          summary: 'Blocked private IP custom HTTP request',
          errorCode: 'SSRF_BLOCKED',
        },
      ],
      totalMatching: 1,
      meta: {
        retentionDays: 90,
        maxEvents: 10000,
        recordingStartedAt: Date.now(),
        lastPrunedAt: null,
        lastPrunedCount: 0,
        prunedTotal: 0,
        totalEvents: 1,
      },
      availableModels: [],
      availableChats: [],
    });
    vi.spyOn(adapters, 'browserListCookies').mockResolvedValue({
      cookies: [
        {
          name: 'ddg_prefs',
          domain: '.duckduckgo.com',
          path: '/',
          secure: true,
          httpOnly: true,
          sameSite: 'Lax',
          expiresMs: null,
          session: true,
        },
      ],
      profileExists: true,
      browserRunning: false,
    });
    vi.spyOn(adapters, 'getAllowedFolder').mockResolvedValue('D:\\Notes');
    const delCookieSpy = vi.spyOn(adapters, 'browserDeleteCookie').mockResolvedValue('ok');
    const clearCookiesSpy = vi.spyOn(adapters, 'browserClearCookies').mockResolvedValue('ok');
    const closeSpy = vi.spyOn(adapters, 'browserClose').mockResolvedValue('ok');
    const clearFolderSpy = vi.spyOn(adapters, 'clearAllowedFolder').mockResolvedValue();
    const recordSpy = vi.spyOn(adapters, 'auditRecordUiDecision').mockResolvedValue();

    render(<SecurityView />);

    await waitFor(() => {
      expect(
        screen.getByText(/Earlier activity before this update wasn't recorded/i),
      ).toBeVisible();
      expect(screen.getByText(/Cloud providers' internal handling/i)).toBeVisible();
      expect(screen.getByText('api.openai.com')).toBeVisible();
      expect(screen.getByText('ddg_prefs')).toBeVisible();
      expect(screen.getByText('network.blocked')).toBeVisible();
    });

    // No fake Stitch items
    expect(screen.queryByText(/Clipboard read/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/telemetry\.example\.invalid/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/sqlite\.wal\.checkpoint/i)).not.toBeInTheDocument();

    // Delete single cookie
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    await waitFor(() => {
      expect(delCookieSpy).toHaveBeenCalledWith('ddg_prefs', '.duckduckgo.com', '/');
    });

    // Revoke all
    fireEvent.click(screen.getByRole('button', { name: 'Revoke all' }));
    expect(screen.getByRole('alertdialog', { name: 'Revoke all confirm' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm revoke' }));
    await waitFor(() => {
      expect(useAppStore.getState().cloudConsentByProvider).toEqual({});
      expect(closeSpy).toHaveBeenCalled();
      expect(clearCookiesSpy).toHaveBeenCalled();
      expect(clearFolderSpy).toHaveBeenCalled();
      expect(recordSpy).toHaveBeenCalledWith(
        expect.objectContaining({ eventType: 'consent.all_revoked' }),
      );
    });
  });
});

import { useEffect, useState, type ReactElement } from 'react';
import { detectLocalProviders } from '../adapters';
import {
  getPresetMeta,
  PROVIDER_PRESETS,
  type DetectedLocalProvider,
  type ProviderPreset,
} from '../core';
import { useRegistryStore } from '../registry';
import { useAppStore } from '../store';
import './FirstRunModal.css';

const CLOUD_PRESETS = PROVIDER_PRESETS.filter((p) => !p.isLocal && p.preset !== 'custom');

export function FirstRunModal(): ReactElement | null {
  const hasCompletedOnboarding = useAppStore((s) => s.hasCompletedOnboarding);
  const completeOnboarding = useAppStore((s) => s.completeOnboarding);

  const providers = useRegistryStore((s) => s.providers);
  const addProvider = useRegistryStore((s) => s.addProvider);
  const refreshAllModels = useRegistryStore((s) => s.refreshAllModels);

  const [detected, setDetected] = useState<DetectedLocalProvider[]>([]);
  const [scanning, setScanning] = useState(true);
  const [cloudPreset, setCloudPreset] = useState<ProviderPreset>('openai');
  const [cloudKey, setCloudKey] = useState('');
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [savingCloud, setSavingCloud] = useState(false);

  useEffect(() => {
    if (hasCompletedOnboarding) {
      return undefined;
    }
    let active = true;
    setScanning(true);
    void detectLocalProviders()
      .then((results) => {
        if (active) {
          setDetected(results);
        }
      })
      .finally(() => {
        if (active) {
          setScanning(false);
        }
      });
    return () => {
      active = false;
    };
  }, [hasCompletedOnboarding]);

  if (hasCompletedOnboarding) {
    return null;
  }

  const handleUseLocal = async (item: DetectedLocalProvider): Promise<void> => {
    const alreadyConfigured = providers.some(
      (p) => p.baseUrl.toLowerCase() === item.base_url.toLowerCase(),
    );
    if (!alreadyConfigured) {
      await addProvider({
        name: item.name,
        preset: item.preset,
        baseUrl: item.base_url,
      });
    }
    await refreshAllModels();
    completeOnboarding();
  };

  const handleSaveCloud = async (): Promise<void> => {
    if (!cloudKey.trim()) {
      return;
    }
    setSavingCloud(true);
    setCloudError(null);
    try {
      const meta = getPresetMeta(cloudPreset);
      await addProvider({
        name: meta.label,
        preset: cloudPreset,
        baseUrl: meta.defaultBaseUrl,
        apiKey: cloudKey,
      });
      await refreshAllModels();
      setCloudKey('');
      completeOnboarding();
    } catch (err) {
      setCloudError(err instanceof Error ? err.message : 'Failed to save cloud provider.');
    } finally {
      setSavingCloud(false);
    }
  };

  return (
    <div
      className="first-run-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="First-run setup"
    >
      <div className="first-run-card">
        <h2 className="first-run-card__title">Welcome to Studio AI</h2>
        <p className="first-run-card__desc">
          Connect a local model server or add a cloud API key (stored securely in your OS keychain).
        </p>

        <div className="first-run-card__section">
          <span className="first-run-card__label">
            {scanning ? 'Scanning local servers...' : 'Local Servers'}
          </span>
          {detected.map((item) => (
            <div key={item.preset} className="first-run-card__row">
              <span>
                {item.name} ·{' '}
                {item.available ? `${String(item.model_count)} models` : 'Not detected'}
              </span>
              {item.available && (
                <button
                  type="button"
                  className="dock-panel__use-btn dock-panel__use-btn--active"
                  onClick={() => {
                    void handleUseLocal(item);
                  }}
                >
                  Use
                </button>
              )}
            </div>
          ))}
        </div>

        <div className="first-run-card__section">
          <span className="first-run-card__label">Or Add a Cloud Provider</span>
          <select
            className="dock-panel__sub-input"
            aria-label="Cloud provider preset"
            value={cloudPreset}
            onChange={(event) => {
              setCloudPreset(event.target.value as ProviderPreset);
            }}
          >
            {CLOUD_PRESETS.map((p) => (
              <option key={p.preset} value={p.preset}>
                {p.label}
              </option>
            ))}
          </select>
          <div className="dock-panel__sub-row">
            <input
              type="password"
              className="dock-panel__sub-input"
              placeholder="Paste API key (saved to OS keychain)..."
              aria-label="Cloud API key"
              value={cloudKey}
              onChange={(event) => {
                setCloudKey(event.target.value);
              }}
            />
            <button
              type="button"
              className="dock-panel__use-btn dock-panel__use-btn--active"
              disabled={!cloudKey.trim() || savingCloud}
              onClick={() => {
                void handleSaveCloud();
              }}
            >
              {savingCloud ? 'Saving...' : 'Save & Continue'}
            </button>
          </div>
          {cloudError && <span className="dock-panel__sub-desc">{cloudError}</span>}
        </div>

        <div className="first-run-card__footer">
          <button
            type="button"
            className="dock-panel__use-btn"
            onClick={() => {
              void refreshAllModels();
              completeOnboarding();
            }}
          >
            Skip for now
          </button>
        </div>
      </div>
    </div>
  );
}

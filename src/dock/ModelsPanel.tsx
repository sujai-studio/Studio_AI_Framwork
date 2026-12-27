import { useMemo, useState, type ReactElement } from 'react';
import { resolveActiveProviderModel, useChatStore } from '../chat';
import {
  getPresetMeta,
  PROVIDER_PRESETS,
  type ConnectionTestResult,
  type ProviderConfig,
  type ProviderPreset,
} from '../core';
import { useRegistryStore } from '../registry';

export interface ModelsPanelProps {
  query: string;
}

export function ModelsPanel({ query }: ModelsPanelProps): ReactElement {
  const providers = useRegistryStore((s) => s.providers);
  const providerModels = useRegistryStore((s) => s.providerModels);
  const modelsStatus = useRegistryStore((s) => s.modelsStatus);
  const modelsError = useRegistryStore((s) => s.modelsError);

  const addProvider = useRegistryStore((s) => s.addProvider);
  const updateProvider = useRegistryStore((s) => s.updateProvider);
  const removeProvider = useRegistryStore((s) => s.removeProvider);
  const clearProviderKey = useRegistryStore((s) => s.clearProviderKey);
  const testProvider = useRegistryStore((s) => s.testProvider);
  const refreshAllModels = useRegistryStore((s) => s.refreshAllModels);

  const preferredModel = useChatStore((s) => s.activeModel);
  const setActiveModel = useChatStore((s) => s.setActiveModel);

  const [showAddForm, setShowAddForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [preset, setPreset] = useState<ProviderPreset>('openai');
  const [nameDraft, setNameDraft] = useState('OpenAI');
  const [urlDraft, setUrlDraft] = useState('https://api.openai.com/v1');
  const [keyDraft, setKeyDraft] = useState('');
  const [testResults, setTestResults] = useState<Record<string, ConnectionTestResult>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const activeModel = useMemo(
    () => resolveActiveProviderModel(preferredModel),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [providerModels, preferredModel],
  );

  const filteredModels = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return providerModels;
    }
    return providerModels.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.providerName.toLowerCase().includes(q) ||
        (m.isLocal ? 'local' : 'cloud').includes(q),
    );
  }, [providerModels, query]);

  const startAdd = (): void => {
    const meta = getPresetMeta('openai');
    setEditingId(null);
    setPreset(meta.preset);
    setNameDraft(meta.label);
    setUrlDraft(meta.defaultBaseUrl);
    setKeyDraft('');
    setFormError(null);
    setShowAddForm(true);
  };

  const startEdit = (provider: ProviderConfig): void => {
    setShowAddForm(false);
    setEditingId(provider.id);
    setPreset(provider.preset);
    setNameDraft(provider.name);
    setUrlDraft(provider.baseUrl);
    setKeyDraft('');
    setFormError(null);
  };

  const handlePresetChange = (nextPreset: ProviderPreset): void => {
    const meta = getPresetMeta(nextPreset);
    setPreset(nextPreset);
    setNameDraft(meta.label);
    setUrlDraft(meta.defaultBaseUrl);
  };

  const handleSaveProvider = async (): Promise<void> => {
    setFormError(null);
    try {
      if (editingId) {
        const existing = providers.find((p) => p.id === editingId);
        await updateProvider({
          id: editingId,
          name: nameDraft,
          baseUrl: urlDraft,
          enabled: existing?.enabled ?? true,
          ...(keyDraft.trim() ? { apiKey: keyDraft } : {}),
        });
        setEditingId(null);
      } else {
        await addProvider({
          name: nameDraft,
          preset,
          baseUrl: urlDraft,
          ...(keyDraft.trim() ? { apiKey: keyDraft } : {}),
        });
        setShowAddForm(false);
      }
      setKeyDraft('');
      await refreshAllModels();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save provider.');
    }
  };

  const handleTest = async (id: string): Promise<void> => {
    const result = await testProvider(id);
    setTestResults((prev) => ({ ...prev, [id]: result }));
  };

  return (
    <>
      {modelsStatus === 'loading' && (
        <div className="dock-panel__banner dock-panel__banner--info" role="status">
          Checking configured providers...
        </div>
      )}

      {modelsError && modelsStatus !== 'loading' && (
        <div className="dock-panel__banner dock-panel__banner--error" role="alert">
          {modelsError}
        </div>
      )}

      <div className="dock-panel__subsection">
        <div className="dock-panel__memory-head">
          <span className="dock-panel__sub-title">Providers ({providers.length})</span>
          <button
            type="button"
            className="dock-panel__use-btn"
            onClick={() => {
              if (showAddForm) {
                setShowAddForm(false);
              } else {
                startAdd();
              }
            }}
          >
            {showAddForm ? 'Cancel' : '+ Add Provider'}
          </button>
        </div>

        {(showAddForm || editingId !== null) && (
          <div className="dock-panel__memory-item">
            {showAddForm && (
              <select
                className="dock-panel__sub-input"
                aria-label="Provider preset"
                value={preset}
                onChange={(event) => {
                  handlePresetChange(event.target.value as ProviderPreset);
                }}
              >
                {PROVIDER_PRESETS.map((item) => (
                  <option key={item.preset} value={item.preset}>
                    {item.label} ({item.isLocal ? 'Local' : 'Cloud'})
                  </option>
                ))}
              </select>
            )}
            <input
              type="text"
              className="dock-panel__sub-input"
              placeholder="Provider name..."
              aria-label="Provider name"
              value={nameDraft}
              onChange={(event) => {
                setNameDraft(event.target.value);
              }}
            />
            <input
              type="url"
              className="dock-panel__sub-input"
              placeholder="Base URL (https:// or http://localhost:...)"
              aria-label="Provider base URL"
              value={urlDraft}
              onChange={(event) => {
                setUrlDraft(event.target.value);
              }}
            />
            <input
              type="password"
              className="dock-panel__sub-input"
              placeholder={
                editingId
                  ? 'Replace API key in OS keychain (leave blank to keep)'
                  : 'API key (saved to OS keychain, optional for local)'
              }
              aria-label="Provider API key"
              value={keyDraft}
              onChange={(event) => {
                setKeyDraft(event.target.value);
              }}
            />
            {formError && <span className="dock-panel__sub-desc">{formError}</span>}
            <div className="dock-panel__sub-row">
              <button
                type="button"
                className="dock-panel__use-btn dock-panel__use-btn--active"
                onClick={() => {
                  void handleSaveProvider();
                }}
              >
                Save Provider
              </button>
              <button
                type="button"
                className="dock-panel__use-btn"
                onClick={() => {
                  setShowAddForm(false);
                  setEditingId(null);
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {providers.map((provider) => {
          const testRes = testResults[provider.id];
          return (
            <div key={provider.id} className="dock-panel__memory-item">
              <div className="dock-panel__memory-head">
                <span className="dock-panel__item-name">
                  {provider.name} · {provider.isLocal ? 'Local' : 'Cloud'}
                </span>
                <div className="dock-panel__sub-row">
                  <button
                    type="button"
                    className="dock-panel__use-btn"
                    onClick={() => {
                      void handleTest(provider.id);
                    }}
                  >
                    Test
                  </button>
                  <button
                    type="button"
                    className="dock-panel__use-btn"
                    onClick={() => {
                      startEdit(provider);
                    }}
                  >
                    Edit
                  </button>
                  {providers.length > 1 && (
                    <button
                      type="button"
                      className="dock-panel__use-btn"
                      onClick={() => {
                        void removeProvider(provider.id);
                      }}
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>
              <span className="dock-panel__sub-desc">
                {provider.baseUrl} · {provider.hasKey ? 'Key in OS keychain' : 'No key'}
              </span>
              {provider.hasKey && (
                <div className="dock-panel__sub-row">
                  <button
                    type="button"
                    className="dock-panel__use-btn"
                    onClick={() => {
                      void clearProviderKey(provider.id);
                    }}
                  >
                    Delete saved key
                  </button>
                </div>
              )}
              {testRes && (
                <span className="dock-panel__sub-desc" role="status">
                  {testRes.ok ? '✓ ' : '✕ '}
                  {testRes.message}
                </span>
              )}
            </div>
          );
        })}
      </div>

      {filteredModels.length === 0 ? (
        <div className="dock-panel__empty">No matching models.</div>
      ) : (
        filteredModels.map((model) => {
          const fullKey = `${model.providerId}::${model.id}`;
          const isActive =
            activeModel?.providerId === model.providerId && activeModel.id === model.id;
          return (
            <div key={fullKey} className="dock-panel__item" role="listitem">
              <div className="dock-panel__item-top">
                <div className="dock-panel__item-info">
                  <span className="dock-panel__item-name">{model.name}</span>
                  <span className="dock-panel__item-desc">
                    {model.providerName} · {model.isLocal ? 'Local' : 'Cloud'}
                  </span>
                </div>
                <button
                  type="button"
                  className={`dock-panel__use-btn${isActive ? ' dock-panel__use-btn--active' : ''}`}
                  onClick={() => {
                    setActiveModel(fullKey);
                  }}
                >
                  {isActive ? 'Active' : 'Use'}
                </button>
              </div>
            </div>
          );
        })
      )}
    </>
  );
}

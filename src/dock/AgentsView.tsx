import {
  Bot,
  Code2,
  FilePenLine,
  MessageSquare,
  Plus,
  Search,
  Sparkles,
  Trash2,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import {
  browserCheckAvailable,
  checkChromeAvailable,
  getAllowedFolder,
  hasSearchApiKey,
} from '../adapters';
import {
  AVAILABLE_TOOL_NAMES,
  DEFAULT_AGENT,
  TOOL_LABELS,
  pluralize,
  type AgentProfile,
} from '../core';
import { isBrowserTool } from '../chat/browserTools';
import { isToolAllowedByManifests } from '../chat/toolRunner';
import { useAgentStore, useRegistryStore } from '../registry';
import { useAppStore } from '../store';
import {
  EmptyState,
  SavedNotice,
  SelectDropdown,
  StatusBanner,
  StatusChip,
  pushToast,
  useSavedNotice,
} from '../ui';
import './WorkspaceViews.css';

interface StarterTemplate {
  readonly id: string;
  readonly name: string;
  readonly instructions: string;
  readonly allowedTools: readonly string[];
  readonly icon: LucideIcon;
}

const STARTER_TEMPLATES: readonly StarterTemplate[] = [
  {
    id: 'writer',
    name: 'Writer',
    instructions:
      'Write clearly, concisely, and naturally. Match the requested tone and avoid filler.',
    allowedTools: ['read_file', 'memory_search'],
    icon: FilePenLine,
  },
  {
    id: 'researcher',
    name: 'Research',
    instructions:
      'Gather accurate facts from available tools, cite sources, and separate verified facts from assumptions.',
    allowedTools: [
      'web_search',
      'open_in_chrome',
      'browser_open',
      'browser_search',
      'browser_read_page',
      'memory_search',
    ],
    icon: Search,
  },
  {
    id: 'coder',
    name: 'Coder',
    instructions:
      'Give practical, minimal, well-structured technical answers. Check files before assuming details.',
    allowedTools: ['list_files', 'read_file', 'get_studio_status'],
    icon: Code2,
  },
] as const;

export function AgentsView(): ReactElement {
  const agents = useAgentStore((s) => s.agents);
  const activeAgentId = useAgentStore((s) => s.activeAgentId);
  const setActiveAgent = useAgentStore((s) => s.setActiveAgent);
  const createAgent = useAgentStore((s) => s.createAgent);
  const updateAgent = useAgentStore((s) => s.updateAgent);
  const deleteAgent = useAgentStore((s) => s.deleteAgent);

  const manifests = useRegistryStore((s) => s.manifests);
  const providerModels = useRegistryStore((s) => s.providerModels);
  const setActiveScreen = useAppStore((s) => s.setActiveScreen);

  const [query, setQuery] = useState('');
  const { savedVisible, triggerSaved, clearSaved } = useSavedNotice();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [hasSearchKey, setHasSearchKey] = useState<boolean | null>(null);
  const [hasAllowedFolder, setHasAllowedFolder] = useState<boolean | null>(null);
  const [hasChrome, setHasChrome] = useState<boolean | null>(null);
  const [hasBrowserAgent, setHasBrowserAgent] = useState<boolean | null>(null);
  const [selectedId, setSelectedId] = useState<string>(activeAgentId || DEFAULT_AGENT.id);
  const [nameDraft, setNameDraft] = useState('');
  const [modelDraft, setModelDraft] = useState<string>('');
  const [instructionsDraft, setInstructionsDraft] = useState('');
  const [toolsDraft, setToolsDraft] = useState<string[]>([...AVAILABLE_TOOL_NAMES]);

  useEffect(() => {
    void Promise.all([
      hasSearchApiKey().catch(() => false),
      getAllowedFolder().catch(() => null),
      checkChromeAvailable().catch(() => false),
      browserCheckAvailable().catch(() => false),
    ]).then(([hasKey, folder, chromeOk, browserOk]) => {
      setHasSearchKey(hasKey);
      setHasAllowedFolder(Boolean(folder));
      setHasChrome(chromeOk);
      setHasBrowserAgent(browserOk);
    });
  }, []);

  const filteredAgents = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return agents;
    }
    return agents.filter(
      (a) => a.name.toLowerCase().includes(q) || a.instructions.toLowerCase().includes(q),
    );
  }, [agents, query]);

  const selectedAgent = useMemo(
    () =>
      selectedId === 'new' ? null : (agents.find((a) => a.id === selectedId) ?? agents[0] ?? null),
    [agents, selectedId],
  );

  useEffect(() => {
    if (selectedAgent) {
      setNameDraft(selectedAgent.name);
      setModelDraft(selectedAgent.model ?? '');
      setInstructionsDraft(selectedAgent.instructions);
      setToolsDraft([...selectedAgent.allowedTools]);
      setConfirmDelete(false);
    }
  }, [selectedAgent]);

  const modelOptions = useMemo(() => {
    const list = [
      { value: '', label: 'Use current model' },
      ...providerModels.map((m) => ({
        value: `${m.providerId}::${m.id}`,
        label: `${m.name} (${m.isLocal ? 'Local' : 'Cloud'})`,
      })),
    ];
    if (modelDraft && !list.some((opt) => opt.value === modelDraft)) {
      list.push({ value: modelDraft, label: `${modelDraft} (Removed or offline)` });
    }
    return list;
  }, [modelDraft, providerModels]);

  const handleNewAgent = (): void => {
    setSelectedId('new');
    setNameDraft('');
    setModelDraft('');
    setInstructionsDraft('Be calm, concise, and direct.');
    setToolsDraft([...AVAILABLE_TOOL_NAMES]);
    clearSaved();
    setConfirmDelete(false);
  };

  const applyTemplate = (template: StarterTemplate): void => {
    setSelectedId('new');
    setNameDraft(template.name);
    setModelDraft('');
    setInstructionsDraft(template.instructions);
    setToolsDraft(
      template.allowedTools.filter((t) =>
        AVAILABLE_TOOL_NAMES.includes(t as (typeof AVAILABLE_TOOL_NAMES)[number]),
      ),
    );
    clearSaved();
    setConfirmDelete(false);
  };

  const toggleTool = (toolName: string): void => {
    clearSaved();
    setToolsDraft((prev) =>
      prev.includes(toolName) ? prev.filter((t) => t !== toolName) : [...prev, toolName],
    );
  };

  const handleSave = (): void => {
    const cleanName = nameDraft.trim();
    if (!cleanName) {
      return;
    }
    if (selectedId === 'new' || !selectedAgent) {
      const created = createAgent({
        name: cleanName,
        instructions: instructionsDraft.trim(),
        model: modelDraft || null,
        allowedTools: toolsDraft,
      });
      setSelectedId(created.id);
    } else {
      const updated: AgentProfile = {
        id: selectedAgent.id,
        name: cleanName,
        instructions: instructionsDraft.trim(),
        model: modelDraft || null,
        allowedTools: toolsDraft,
      };
      updateAgent(updated);
    }
    triggerSaved();
  };

  const isDefault = selectedAgent?.id === DEFAULT_AGENT.id;

  const selectedToolLabels = useMemo(
    () =>
      toolsDraft
        .filter((t) => AVAILABLE_TOOL_NAMES.includes(t as (typeof AVAILABLE_TOOL_NAMES)[number]))
        .map((t) => TOOL_LABELS[t as keyof typeof TOOL_LABELS]),
    [toolsDraft],
  );

  const activeModelLabel = useMemo(
    () =>
      modelDraft
        ? (providerModels.find((m) => `${m.providerId}::${m.id}` === modelDraft)?.name ??
          modelDraft)
        : 'your current global model',
    [modelDraft, providerModels],
  );

  return (
    <section className="v2-page" aria-label="Agents">
      <header className="v2-page__header">
        <div>
          <div className="v2-page__title-row">
            <h1 className="v2-page__title">Agents</h1>
            <span className="v2-count-pill">{pluralize(agents.length, 'agent')}</span>
          </div>
          <p className="v2-page__subtitle">
            Decide how the AI behaves, which model it uses, and what it may access.
          </p>
        </div>
        <div className="v2-page__header-actions">
          <button type="button" className="v2-btn v2-btn--primary" onClick={handleNewAgent}>
            <Plus size={15} strokeWidth={2} aria-hidden="true" />
            <span>New agent</span>
          </button>
        </div>
      </header>

      <div className="v2-toolbar">
        <input
          type="search"
          className="v2-page__search v2-toolbar__search"
          placeholder="Search agents"
          aria-label="Search agents"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
          }}
        />
        <div className="v2-templates-row" aria-label="Starter templates">
          <span className="v2-section-label">Templates:</span>
          {STARTER_TEMPLATES.map((template) => {
            const Icon = template.icon;
            return (
              <button
                key={template.id}
                type="button"
                className="v2-template-chip"
                onClick={() => {
                  applyTemplate(template);
                }}
              >
                <Icon size={13} strokeWidth={1.75} aria-hidden="true" />
                <span>{template.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      {filteredAgents.length === 0 ? (
        <EmptyState
          title="No matching agents"
          description="Try a different search term or create a new agent."
          actionLabel="Clear search"
          onAction={() => {
            setQuery('');
          }}
        />
      ) : (
        <div className="v2-card-grid" aria-label="Agent gallery">
          {filteredAgents.map((agent) => {
            const isSelected = selectedId !== 'new' && selectedAgent?.id === agent.id;
            const isActive = activeAgentId === agent.id;
            const modelMatch = agent.model
              ? providerModels.find((m) => `${m.providerId}::${m.id}` === agent.model)
              : null;
            return (
              <button
                key={agent.id}
                type="button"
                className={`v2-gallery-card v2-gallery-card--interactive${isSelected ? ' v2-gallery-card--active' : ''}`}
                onClick={() => {
                  setSelectedId(agent.id);
                  clearSaved();
                  setConfirmDelete(false);
                }}
              >
                <div className="v2-gallery-card__top">
                  <div className="v2-gallery-card__identity">
                    <span className="v2-gallery-card__icon" aria-hidden="true">
                      <Bot size={16} strokeWidth={1.75} />
                    </span>
                    <span className="v2-gallery-card__title">{agent.name}</span>
                  </div>
                  {isActive && <StatusChip variant="ready" label="Active" />}
                </div>
                <p className="v2-gallery-card__desc">
                  {agent.instructions || 'No custom instructions.'}
                </p>
                <div className="v2-chip-row">
                  <span className="v2-chip v2-chip--mono">
                    {agent.model ? (modelMatch?.name ?? agent.model) : 'Global model'}
                  </span>
                  <span className="v2-chip">{pluralize(agent.allowedTools.length, 'tool')}</span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      <div className="v2-detail-card">
        <div className="v2-detail-card__head">
          <div>
            <div className="v2-detail-card__title-row">
              <h2 className="v2-detail-card__title">
                {selectedId === 'new' ? 'New agent' : (selectedAgent?.name ?? 'Agent')}
              </h2>
              {selectedAgent && activeAgentId === selectedAgent.id && (
                <StatusChip variant="ready" label="Active" />
              )}
            </div>
            {isDefault && (
              <p className="v2-detail-card__desc">Default workspace agent. Cannot be deleted.</p>
            )}
          </div>

          {selectedAgent && (
            <div className="v2-page__header-actions">
              {activeAgentId !== selectedAgent.id && (
                <button
                  type="button"
                  className="v2-btn"
                  onClick={() => {
                    setActiveAgent(selectedAgent.id);
                    pushToast({
                      variant: 'success',
                      message: `Active agent: ${selectedAgent.name}`,
                    });
                  }}
                >
                  Use this agent
                </button>
              )}
              <button
                type="button"
                className="v2-btn"
                onClick={() => {
                  setActiveAgent(selectedAgent.id);
                  setActiveScreen('start');
                }}
              >
                <MessageSquare size={14} strokeWidth={1.75} aria-hidden="true" />
                <span>Try in chat</span>
              </button>
            </div>
          )}
        </div>

        <div className="v2-summary-box" role="note">
          <Sparkles
            size={15}
            strokeWidth={1.75}
            aria-hidden="true"
            className="v2-summary-box__icon"
          />
          <div>
            <p className="v2-summary-box__title">This agent can...</p>
            <p className="v2-summary-box__text">
              {selectedToolLabels.length === 0
                ? `Answer using ${activeModelLabel}, with no external tools enabled.`
                : `Answer using ${activeModelLabel}, and request approval to use ${pluralize(selectedToolLabels.length, 'tool')}.`}
            </p>
            {selectedToolLabels.length > 0 && (
              <details style={{ marginTop: 6 }}>
                <summary
                  className="v2-summary-box__text"
                  style={{ cursor: 'pointer', fontWeight: 500 }}
                >
                  Show enabled tools
                </summary>
                <p className="v2-summary-box__text" style={{ marginTop: 4 }}>
                  {selectedToolLabels.join(', ')}
                </p>
              </details>
            )}
          </div>
        </div>

        {modelDraft && !providerModels.some((m) => `${m.providerId}::${m.id}` === modelDraft) && (
          <StatusBanner
            variant="warning"
            message={`Saved model "${modelDraft}" is removed or offline.`}
            actionLabel="Use current model"
            onAction={() => {
              setModelDraft('');
              clearSaved();
            }}
          />
        )}

        <div className="v2-form-grid">
          <div className="v2-field">
            <label htmlFor="agent-name" className="v2-field__label">
              Name
            </label>
            <input
              id="agent-name"
              type="text"
              className="v2-input"
              placeholder="Agent name"
              value={nameDraft}
              onChange={(event) => {
                setNameDraft(event.target.value);
                clearSaved();
              }}
            />
          </div>

          <div className="v2-field">
            <span className="v2-field__label">Model</span>
            <SelectDropdown
              ariaLabel="Agent model"
              value={modelDraft}
              options={modelOptions}
              onChange={(next) => {
                setModelDraft(next);
                clearSaved();
              }}
            />
          </div>
        </div>

        <div className="v2-field">
          <label htmlFor="agent-instructions" className="v2-field__label">
            Instructions
          </label>
          <textarea
            id="agent-instructions"
            className="v2-textarea"
            placeholder="System instructions for this agent..."
            value={instructionsDraft}
            onChange={(event) => {
              setInstructionsDraft(event.target.value);
              clearSaved();
            }}
          />
        </div>

        <div className="v2-field">
          <span className="v2-field__label">Allowed tools</span>
          {hasBrowserAgent === false && (
            <StatusBanner
              variant="warning"
              message="Browser Agent tools need Chrome or Edge installed on this PC."
            />
          )}
          <div className="v2-sublist">
            {AVAILABLE_TOOL_NAMES.map((toolName) => {
              const enabled = toolsDraft.includes(toolName);
              const allowedInTools = isToolAllowedByManifests(toolName, manifests);
              const setupStatus = !allowedInTools
                ? { variant: 'disabled' as const, label: 'Turned off in Tools' }
                : toolName === 'web_search' && hasSearchKey === false
                  ? { variant: 'needs-setup' as const, label: 'Needs Brave API key' }
                  : toolName === 'open_in_chrome' && hasChrome === false
                    ? { variant: 'needs-setup' as const, label: 'Needs Chrome' }
                    : isBrowserTool(toolName) && hasBrowserAgent === false
                      ? null
                      : (toolName === 'list_files' ||
                            toolName === 'read_file' ||
                            toolName === 'write_file' ||
                            toolName === 'delete_file') &&
                          hasAllowedFolder === false
                        ? { variant: 'needs-setup' as const, label: 'Needs folder' }
                        : null;
              return (
                <button
                  key={toolName}
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  className="v2-sublist__row v2-sublist__btn"
                  onClick={() => {
                    toggleTool(toolName);
                  }}
                >
                  <span className="v2-list-card__title">{TOOL_LABELS[toolName]}</span>
                  <span className="v2-page__header-actions">
                    {setupStatus && (
                      <StatusChip variant={setupStatus.variant} label={setupStatus.label} />
                    )}
                    <StatusChip
                      variant={enabled ? 'ready' : 'disabled'}
                      label={enabled ? 'On' : 'Off'}
                    />
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="v2-detail-footer">
          {confirmDelete && selectedAgent && !isDefault ? (
            <div className="v2-page__header-actions">
              <button
                type="button"
                className="v2-btn v2-btn--danger"
                onClick={() => {
                  deleteAgent(selectedAgent.id);
                  setSelectedId(DEFAULT_AGENT.id);
                  setConfirmDelete(false);
                  clearSaved();
                  pushToast({ variant: 'success', message: 'Agent deleted' });
                }}
              >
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
              className="v2-btn v2-btn--danger-outline"
              disabled={!selectedAgent || isDefault}
              onClick={() => {
                setConfirmDelete(true);
              }}
            >
              <Trash2 size={14} strokeWidth={1.75} aria-hidden="true" />
              <span>Delete agent</span>
            </button>
          )}

          <span className="ui-save-group">
            <SavedNotice visible={savedVisible} />
            <button
              type="button"
              className="v2-btn v2-btn--primary"
              disabled={!nameDraft.trim()}
              onClick={handleSave}
            >
              Save
            </button>
          </span>
        </div>
      </div>
    </section>
  );
}

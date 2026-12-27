import { useMemo, useState, type ReactElement } from 'react';
import { AVAILABLE_TOOL_NAMES, pluralize, TOOL_LABELS, type AgentProfile } from '../core';
import { useAgentStore, useRegistryStore } from '../registry';
import { SelectDropdown } from '../ui';

export interface AgentsPanelProps {
  query: string;
}

export function AgentsPanel({ query }: AgentsPanelProps): ReactElement {
  const agents = useAgentStore((s) => s.agents);
  const activeAgentId = useAgentStore((s) => s.activeAgentId);
  const setActiveAgent = useAgentStore((s) => s.setActiveAgent);
  const createAgent = useAgentStore((s) => s.createAgent);
  const updateAgent = useAgentStore((s) => s.updateAgent);
  const deleteAgent = useAgentStore((s) => s.deleteAgent);

  const providerModels = useRegistryStore((s) => s.providerModels);

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const [instructionsDraft, setInstructionsDraft] = useState('');
  const [modelDraft, setModelDraft] = useState<string>('');
  const [toolsDraft, setToolsDraft] = useState<string[]>([...AVAILABLE_TOOL_NAMES]);

  const modelOptions = useMemo(
    () => [
      { value: '', label: 'Use Active Model' },
      ...providerModels.map((m) => ({
        value: `${m.providerId}::${m.id}`,
        label: `${m.name} (${m.isLocal ? 'Local' : 'Cloud'})`,
      })),
    ],
    [providerModels],
  );

  const filteredAgents = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return agents;
    }
    return agents.filter(
      (a) => a.name.toLowerCase().includes(q) || a.instructions.toLowerCase().includes(q),
    );
  }, [agents, query]);

  const startCreate = (): void => {
    setEditingId(null);
    setNameDraft('');
    setInstructionsDraft('');
    setModelDraft('');
    setToolsDraft([...AVAILABLE_TOOL_NAMES]);
    setShowForm(true);
  };

  const startEdit = (agent: AgentProfile): void => {
    setEditingId(agent.id);
    setNameDraft(agent.name);
    setInstructionsDraft(agent.instructions);
    setModelDraft(agent.model ?? '');
    setToolsDraft([...agent.allowedTools]);
    setShowForm(true);
  };

  const toggleTool = (toolName: string): void => {
    setToolsDraft((prev) =>
      prev.includes(toolName) ? prev.filter((t) => t !== toolName) : [...prev, toolName],
    );
  };

  const handleSave = (): void => {
    const cleanName = nameDraft.trim() || 'Custom Agent';
    const modelVal = modelDraft.trim() || null;

    if (editingId) {
      updateAgent({
        id: editingId,
        name: cleanName,
        instructions: instructionsDraft.trim(),
        model: modelVal,
        allowedTools: toolsDraft,
      });
    } else {
      createAgent({
        name: cleanName,
        instructions: instructionsDraft.trim(),
        model: modelVal,
        allowedTools: toolsDraft,
      });
    }
    setShowForm(false);
    setEditingId(null);
  };

  return (
    <>
      <div className="dock-panel__subsection">
        <div className="dock-panel__memory-head">
          <span className="dock-panel__sub-title">{pluralize(agents.length, 'Agent')}</span>
          <button
            type="button"
            className="dock-panel__use-btn"
            onClick={() => {
              if (showForm) {
                setShowForm(false);
                setEditingId(null);
              } else {
                startCreate();
              }
            }}
          >
            {showForm ? 'Cancel' : '+ New Agent'}
          </button>
        </div>

        {showForm && (
          <div className="dock-panel__memory-item">
            <input
              type="text"
              className="dock-panel__sub-input"
              placeholder="Agent name..."
              aria-label="Agent name"
              value={nameDraft}
              onChange={(event) => {
                setNameDraft(event.target.value);
              }}
            />
            <textarea
              rows={2}
              className="dock-panel__sub-input"
              placeholder="System instructions..."
              aria-label="Agent instructions"
              value={instructionsDraft}
              onChange={(event) => {
                setInstructionsDraft(event.target.value);
              }}
            />
            <SelectDropdown
              ariaLabel="Agent model"
              value={modelDraft}
              options={modelOptions}
              onChange={(next) => {
                setModelDraft(next);
              }}
            />
            <div className="dock-panel__perms">
              {AVAILABLE_TOOL_NAMES.map((toolName) => {
                const checked = toolsDraft.includes(toolName);
                return (
                  <button
                    key={toolName}
                    type="button"
                    aria-pressed={checked}
                    className={`dock-panel__use-btn${checked ? ' dock-panel__use-btn--active' : ''}`}
                    onClick={() => {
                      toggleTool(toolName);
                    }}
                  >
                    {TOOL_LABELS[toolName]}
                  </button>
                );
              })}
            </div>
            <div className="dock-panel__sub-row">
              <button
                type="button"
                className="dock-panel__use-btn dock-panel__use-btn--active"
                onClick={handleSave}
              >
                Save Agent
              </button>
            </div>
          </div>
        )}
      </div>

      {filteredAgents.length === 0 ? (
        <div className="dock-panel__empty">No matching agents.</div>
      ) : (
        filteredAgents.map((agent) => {
          const isActive = agent.id === activeAgentId;
          return (
            <div key={agent.id} className="dock-panel__item" role="listitem">
              <div className="dock-panel__item-top">
                <div className="dock-panel__item-info">
                  <span className="dock-panel__item-name">{agent.name}</span>
                  <span className="dock-panel__item-desc">
                    {agent.instructions || 'Default instructions'} ·{' '}
                    {pluralize(agent.allowedTools.length, 'tool')}
                  </span>
                </div>
                <div className="dock-panel__item-actions">
                  <button
                    type="button"
                    className={`dock-panel__use-btn${isActive ? ' dock-panel__use-btn--active' : ''}`}
                    onClick={() => {
                      setActiveAgent(agent.id);
                    }}
                  >
                    {isActive ? 'Active' : 'Use'}
                  </button>
                  <button
                    type="button"
                    className="dock-panel__use-btn"
                    onClick={() => {
                      startEdit(agent);
                    }}
                  >
                    Edit
                  </button>
                  {agents.length > 1 && (
                    <button
                      type="button"
                      className="dock-panel__use-btn"
                      onClick={() => {
                        deleteAgent(agent.id);
                      }}
                    >
                      Delete
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })
      )}
    </>
  );
}

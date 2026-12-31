import { X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactElement, type SyntheticEvent } from 'react';
import {
  extractTemplateParam,
  slugifyToolName,
  validateToolUrlTemplate,
  type CreateCustomToolInput,
  type CustomToolAction,
} from '../registry';
import { FieldError, SelectDropdown } from '../ui';
import './CreateToolModal.css';

interface ToolPreset {
  readonly id: string;
  readonly label: string;
  readonly input: CreateCustomToolInput;
}

const TOOL_PRESETS: readonly ToolPreset[] = [
  {
    id: 'weather',
    label: 'Weather API',
    input: {
      name: 'Weather Lookup',
      description: 'Get the current weather for a city using wttr.in.',
      action: 'http_get',
      urlTemplate: 'https://wttr.in/{city}?format=3',
      paramName: 'city',
      paramDescription: 'City name to check the weather for (e.g. London or Chennai).',
    },
  },
  {
    id: 'youtube',
    label: 'YouTube Search',
    input: {
      name: 'YouTube Search',
      description: 'Open YouTube search results in Google Chrome for a topic.',
      action: 'open_url',
      urlTemplate: 'https://www.youtube.com/results?search_query={query}',
      paramName: 'query',
      paramDescription: 'Words to search for on YouTube.',
    },
  },
  {
    id: 'wiki',
    label: 'Wikipedia Summary',
    input: {
      name: 'Wikipedia Summary',
      description: 'Fetch a concise JSON summary for an encyclopedia topic.',
      action: 'http_get',
      urlTemplate: 'https://en.wikipedia.org/api/rest_v1/page/summary/{topic}',
      paramName: 'topic',
      paramDescription: 'Topic title (e.g. Python_(programming_language)).',
    },
  },
] as const;

const ACTION_OPTIONS = [
  { value: 'http_get', label: 'HTTP GET (fetch data from API)' },
  { value: 'http_post', label: 'HTTP POST (send JSON to webhook / API)' },
  { value: 'open_url', label: 'Open URL in Google Chrome' },
];

export interface CreateToolModalProps {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly onCreate: (input: CreateCustomToolInput) => void;
}

export function CreateToolModal({
  isOpen,
  onClose,
  onCreate,
}: CreateToolModalProps): ReactElement | null {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [action, setAction] = useState<CustomToolAction>('http_get');
  const [urlTemplate, setUrlTemplate] = useState('');
  const [paramName, setParamName] = useState('');
  const [paramDescription, setParamDescription] = useState('');
  const [bodyTemplate, setBodyTemplate] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [urlError, setUrlError] = useState<string | null>(null);

  const nameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }
    setName('');
    setDescription('');
    setAction('http_get');
    setUrlTemplate('');
    setParamName('');
    setParamDescription('');
    setBodyTemplate('');
    setNameError(null);
    setUrlError(null);
    requestAnimationFrame(() => {
      nameInputRef.current?.focus();
    });

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  const previewFunctionName = useMemo(() => slugifyToolName(name || 'my_tool'), [name]);
  const detectedParam = useMemo(
    () => extractTemplateParam(urlTemplate, bodyTemplate),
    [bodyTemplate, urlTemplate],
  );

  if (!isOpen) {
    return null;
  }

  const applyPreset = (preset: ToolPreset): void => {
    setName(preset.input.name);
    setDescription(preset.input.description);
    setAction(preset.input.action);
    setUrlTemplate(preset.input.urlTemplate);
    setParamName(preset.input.paramName);
    setParamDescription(preset.input.paramDescription);
    setBodyTemplate(preset.input.bodyTemplate ?? '');
    setNameError(null);
    setUrlError(null);
  };

  const handleSubmit = (event: SyntheticEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const cleanName = name.trim();
    const nextNameError = cleanName ? null : 'Give your tool a short name.';
    const nextUrlError = validateToolUrlTemplate(urlTemplate);
    setNameError(nextNameError);
    setUrlError(nextUrlError);
    if (nextNameError || nextUrlError) {
      return;
    }

    onCreate({
      name: cleanName,
      description: description.trim() || `Run ${cleanName}.`,
      action,
      urlTemplate: urlTemplate.trim(),
      paramName: paramName.trim() || detectedParam || '',
      paramDescription: paramDescription.trim(),
      ...(action === 'http_post' ? { bodyTemplate: bodyTemplate.trim() } : {}),
    });
    onClose();
  };

  return (
    <div
      className="create-tool-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <section
        className="create-tool-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-tool-title"
      >
        <div className="create-tool-modal__head">
          <div>
            <h2 id="create-tool-title" className="create-tool-modal__title">
              Create custom tool
            </h2>
            <p className="create-tool-modal__subtitle">
              Add a working API call, webhook, or browser shortcut. The AI always asks for your
              approval before running it.
            </p>
          </div>
          <button
            type="button"
            className="v2-icon-btn"
            aria-label="Close"
            onClick={onClose}
          >
            <X size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        <div className="create-tool-modal__presets">
          <span className="v2-section-label">Start from:</span>
          {TOOL_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="v2-template-chip"
              onClick={() => {
                applyPreset(preset);
              }}
            >
              {preset.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="v2-field" style={{ gap: 14 }}>
          <div className="v2-form-grid">
            <div className="v2-field">
              <label htmlFor="custom-tool-name" className="v2-field__label">
                Tool name
              </label>
              <input
                ref={nameInputRef}
                id="custom-tool-name"
                type="text"
                className="v2-input"
                placeholder="e.g. Weather Lookup"
                aria-invalid={Boolean(nameError)}
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  if (nameError) setNameError(null);
                }}
              />
              <FieldError message={nameError} />
            </div>

            <div className="v2-field">
              <span className="v2-field__label">Action</span>
              <SelectDropdown
                ariaLabel="Custom tool action"
                value={action}
                options={ACTION_OPTIONS}
                onChange={(next) => {
                  setAction(next as CustomToolAction);
                }}
              />
            </div>
          </div>

          <div className="v2-field">
            <label htmlFor="custom-tool-url" className="v2-field__label">
              URL template (use {'{query}'} for dynamic input)
            </label>
            <input
              id="custom-tool-url"
              type="text"
              className="v2-input v2-input--mono"
              placeholder="https://wttr.in/{city}?format=3"
              aria-invalid={Boolean(urlError)}
              value={urlTemplate}
              onChange={(event) => {
                setUrlTemplate(event.target.value);
                if (urlError) setUrlError(null);
              }}
            />
            <FieldError message={urlError} />
          </div>

          {action === 'http_post' && (
            <div className="v2-field">
              <label htmlFor="custom-tool-body" className="v2-field__label">
                JSON body template (optional)
              </label>
              <textarea
                id="custom-tool-body"
                className="v2-textarea v2-input--mono"
                placeholder='{"query": "{query}"}'
                value={bodyTemplate}
                onChange={(event) => {
                  setBodyTemplate(event.target.value);
                }}
              />
            </div>
          )}

          <div className="v2-form-grid">
            <div className="v2-field">
              <label htmlFor="custom-tool-param" className="v2-field__label">
                Parameter name {detectedParam ? `(detected: ${detectedParam})` : '(optional)'}
              </label>
              <input
                id="custom-tool-param"
                type="text"
                className="v2-input v2-input--mono"
                placeholder={detectedParam || 'query'}
                value={paramName}
                onChange={(event) => {
                  setParamName(event.target.value);
                }}
              />
            </div>

            <div className="v2-field">
              <label htmlFor="custom-tool-param-desc" className="v2-field__label">
                Parameter hint for AI
              </label>
              <input
                id="custom-tool-param-desc"
                type="text"
                className="v2-input"
                placeholder="e.g. City name to look up"
                value={paramDescription}
                onChange={(event) => {
                  setParamDescription(event.target.value);
                }}
              />
            </div>
          </div>

          <div className="v2-field">
            <label htmlFor="custom-tool-desc" className="v2-field__label">
              When should the AI use this tool?
            </label>
            <textarea
              id="custom-tool-desc"
              className="v2-textarea"
              placeholder="Explain briefly what this tool returns so the model knows when to call it."
              value={description}
              onChange={(event) => {
                setDescription(event.target.value);
              }}
            />
          </div>

          <div className="create-tool-modal__preview">
            <span>
              Tool function: <strong>{previewFunctionName}</strong>
            </span>
            <span>
              {action === 'open_url'
                ? 'Opens the resolved URL locally in Google Chrome after your approval.'
                : 'Sends only the approved request to this URL and returns untrusted data to the AI.'}
            </span>
          </div>

          <div className="create-tool-modal__footer">
            <button type="button" className="v2-btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="v2-btn v2-btn--primary">
              Create tool
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

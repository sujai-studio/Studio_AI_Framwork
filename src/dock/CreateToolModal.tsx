import {
  BookOpen,
  ChevronRight,
  CloudSun,
  Download,
  FileText,
  Globe,
  Info,
  Link2,
  Play,
  Send,
  SlidersHorizontal,
  Tag,
  Terminal,
  Wrench,
  X,
  type LucideIcon,
} from 'lucide-react';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type SyntheticEvent,
} from 'react';
import {
  extractTemplateParam,
  slugifyToolName,
  validateToolUrlTemplate,
  type CreateCustomToolInput,
  type CustomToolAction,
} from '../registry';
import { FieldError } from '../ui';
import './CreateToolModal.css';

interface ToolPreset {
  readonly id: string;
  readonly label: string;
  readonly icon: LucideIcon;
  readonly input: CreateCustomToolInput;
}

const TOOL_PRESETS: readonly ToolPreset[] = [
  {
    id: 'weather',
    label: 'Weather',
    icon: CloudSun,
    input: {
      name: 'Weather Lookup',
      description: 'Get current weather for a city.',
      action: 'http_get',
      urlTemplate: 'https://wttr.in/{city}?format=3',
      paramName: 'city',
      paramDescription: 'City name',
    },
  },
  {
    id: 'youtube',
    label: 'YouTube',
    icon: Play,
    input: {
      name: 'YouTube Search',
      description: 'Open YouTube search results in Chrome.',
      action: 'open_url',
      urlTemplate: 'https://www.youtube.com/results?search_query={query}',
      paramName: 'query',
      paramDescription: 'Search words',
    },
  },
  {
    id: 'wiki',
    label: 'Wikipedia',
    icon: BookOpen,
    input: {
      name: 'Wikipedia Summary',
      description: 'Fetch a short summary for a topic.',
      action: 'http_get',
      urlTemplate: 'https://en.wikipedia.org/api/rest_v1/page/summary/{topic}',
      paramName: 'topic',
      paramDescription: 'Topic title',
    },
  },
] as const;

interface ActionChoice {
  readonly value: CustomToolAction;
  readonly label: string;
  readonly icon: LucideIcon;
}

const ACTION_CHOICES: readonly ActionChoice[] = [
  { value: 'http_get', label: 'GET', icon: Download },
  { value: 'http_post', label: 'POST', icon: Send },
  { value: 'open_url', label: 'Chrome', icon: Globe },
] as const;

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

  const previewFunctionName = useMemo(() => slugifyToolName(name || 'tool'), [name]);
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
    const nextNameError = cleanName ? null : 'Enter a tool name.';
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
          <div className="create-tool-modal__head-left">
            <span className="create-tool-modal__icon" aria-hidden="true">
              <Wrench size={18} strokeWidth={1.75} />
            </span>
            <div>
              <h2 id="create-tool-title" className="create-tool-modal__title">
                New tool
              </h2>
              <p className="create-tool-modal__subtitle">Asks approval before every run.</p>
            </div>
          </div>
          <button type="button" className="v2-icon-btn" aria-label="Close" onClick={onClose}>
            <X size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        <div className="create-tool-section">
          <span className="create-tool-section-label">Presets</span>
          <div className="create-tool-modal__presets" role="group" aria-label="Starter presets">
            {TOOL_PRESETS.map((preset) => {
              const Icon = preset.icon;
              return (
                <button
                  key={preset.id}
                  type="button"
                  className="create-tool-preset"
                  onClick={() => {
                    applyPreset(preset);
                  }}
                >
                  <Icon size={14} strokeWidth={1.75} aria-hidden="true" />
                  <span>{preset.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="create-tool-modal__form">
          <div className="create-tool-section">
            <span className="create-tool-section-label">Method</span>
            <div className="create-tool-segmented" role="radiogroup" aria-label="Action type">
              {ACTION_CHOICES.map((choice) => {
                const Icon = choice.icon;
                const isActive = action === choice.value;
                return (
                  <button
                    key={choice.value}
                    type="button"
                    role="radio"
                    aria-checked={isActive}
                    className={`create-tool-seg-btn${isActive ? ' create-tool-seg-btn--active' : ''}`}
                    onClick={() => {
                      setAction(choice.value);
                    }}
                  >
                    <Icon size={14} strokeWidth={1.75} aria-hidden="true" />
                    <span>{choice.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="v2-field">
            <label htmlFor="custom-tool-name" className="create-tool-label">
              <Tag size={13} strokeWidth={1.75} aria-hidden="true" />
              <span>Name</span>
            </label>
            <input
              ref={nameInputRef}
              id="custom-tool-name"
              type="text"
              className="v2-input"
              placeholder="Weather Lookup"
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
            <label htmlFor="custom-tool-url" className="create-tool-label">
              <Link2 size={13} strokeWidth={1.75} aria-hidden="true" />
              <span>URL</span>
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
              <label htmlFor="custom-tool-body" className="create-tool-label">
                <Send size={13} strokeWidth={1.75} aria-hidden="true" />
                <span>JSON body</span>
              </label>
              <textarea
                id="custom-tool-body"
                className="v2-textarea v2-input--mono create-tool-textarea"
                placeholder='{"query": "{query}"}'
                value={bodyTemplate}
                onChange={(event) => {
                  setBodyTemplate(event.target.value);
                }}
              />
            </div>
          )}

          <div className="v2-field">
            <label htmlFor="custom-tool-desc" className="create-tool-label">
              <FileText size={13} strokeWidth={1.75} aria-hidden="true" />
              <span>Description</span>
            </label>
            <textarea
              id="custom-tool-desc"
              className="v2-textarea create-tool-textarea"
              placeholder="When should the AI use this?"
              value={description}
              onChange={(event) => {
                setDescription(event.target.value);
              }}
            />
          </div>

          <details className="create-tool-advanced">
            <summary className="create-tool-advanced__summary">
              <ChevronRight
                size={14}
                strokeWidth={1.75}
                className="create-tool-advanced__chevron"
                aria-hidden="true"
              />
              <SlidersHorizontal size={13} strokeWidth={1.75} aria-hidden="true" />
              <span>Advanced{detectedParam ? ` · {${detectedParam}}` : ''}</span>
            </summary>
            <div className="v2-form-grid create-tool-advanced__body">
              <div className="v2-field">
                <label htmlFor="custom-tool-param" className="create-tool-label">
                  <SlidersHorizontal size={13} strokeWidth={1.75} aria-hidden="true" />
                  <span>Parameter</span>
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
                <label htmlFor="custom-tool-param-desc" className="create-tool-label">
                  <Info size={13} strokeWidth={1.75} aria-hidden="true" />
                  <span>Hint</span>
                </label>
                <input
                  id="custom-tool-param-desc"
                  type="text"
                  className="v2-input"
                  placeholder="City name"
                  value={paramDescription}
                  onChange={(event) => {
                    setParamDescription(event.target.value);
                  }}
                />
              </div>
            </div>
          </details>

          <div className="create-tool-modal__footer">
            <span className="create-tool-fn-pill" title={previewFunctionName}>
              <Terminal size={12} strokeWidth={1.75} aria-hidden="true" />
              <span>{previewFunctionName}</span>
            </span>
            <div className="create-tool-footer-actions">
              <button type="button" className="v2-btn" onClick={onClose}>
                Cancel
              </button>
              <button
                type="submit"
                className="v2-btn v2-btn--primary"
                disabled={!name.trim() || !urlTemplate.trim()}
              >
                Create tool
              </button>
            </div>
          </div>
        </form>
      </section>
    </div>
  );
}

import { create } from 'zustand';
import type { OllamaToolDefinition } from '../adapters';
import type { Manifest } from './manifest';

export type CustomToolAction = 'http_get' | 'http_post' | 'open_url';

export interface CustomTool {
  readonly id: string;
  readonly name: string;
  readonly toolName: string;
  readonly description: string;
  readonly action: CustomToolAction;
  readonly urlTemplate: string;
  readonly paramName: string;
  readonly paramDescription: string;
  readonly bodyTemplate: string;
  readonly enabled: boolean;
  readonly createdAt: number;
}

export interface CreateCustomToolInput {
  readonly name: string;
  readonly description: string;
  readonly action: CustomToolAction;
  readonly urlTemplate: string;
  readonly paramName: string;
  readonly paramDescription: string;
  readonly bodyTemplate?: string;
}

const CUSTOM_TOOLS_STORAGE_KEY = 'studio-ai.custom-tools.v1';

export function slugifyToolName(rawName: string): string {
  const slug = rawName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  return `custom_${slug || 'tool'}`;
}

export function extractTemplateParam(urlTemplate: string, bodyTemplate = ''): string | null {
  const combined = `${urlTemplate} ${bodyTemplate}`;
  const match = /\{([a-zA-Z_][a-zA-Z0-9_]*)\}/.exec(combined);
  return match?.[1] ?? null;
}

export function validateToolUrlTemplate(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return 'Enter a URL starting with http:// or https://.';
  }
  // Replace placeholders with dummy value so URL() can parse templates cleanly
  const sample = trimmed.replace(/\{[a-zA-Z_][a-zA-Z0-9_]*\}/g, 'test');
  try {
    const parsed = new URL(sample);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return 'URL must start with http:// or https://.';
    }
    return null;
  } catch {
    return 'Enter a valid URL (for example https://wttr.in/{city}?format=3).';
  }
}

export function buildCustomToolUrl(tool: CustomTool, args: Record<string, unknown>): string {
  const rawValue = tool.paramName ? args[tool.paramName] : '';
  const valueStr =
    typeof rawValue === 'string'
      ? rawValue
      : typeof rawValue === 'number' || typeof rawValue === 'boolean'
        ? String(rawValue)
        : '';
  const encoded = encodeURIComponent(valueStr);
  const replaced = tool.urlTemplate.replaceAll(`{${tool.paramName}}`, encoded);
  const parsed = new URL(replaced);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are allowed.');
  }
  return parsed.toString();
}

export function buildCustomToolBody(tool: CustomTool, args: Record<string, unknown>): string {
  const rawValue = tool.paramName ? args[tool.paramName] : '';
  const valueStr =
    typeof rawValue === 'string'
      ? rawValue
      : typeof rawValue === 'number' || typeof rawValue === 'boolean'
        ? String(rawValue)
        : '';
  const escaped = JSON.stringify(valueStr).slice(1, -1);
  return tool.bodyTemplate.replaceAll(`{${tool.paramName}}`, escaped);
}

export function toCustomToolManifest(tool: CustomTool): Manifest {
  const permissions =
    tool.action === 'open_url' ? ['browser:open', 'custom'] : ['network:http', 'custom'];
  return {
    id: tool.id,
    type: 'tools',
    name: tool.name,
    icon: tool.action === 'open_url' ? 'globe' : 'terminal',
    permissions,
    settingsSchema: {},
    enabled: tool.enabled,
    description: tool.description,
  };
}

export function toCustomToolDefinition(tool: CustomTool): OllamaToolDefinition {
  const properties: Record<string, { type: string; description: string }> = {};
  const required: string[] = [];

  if (tool.paramName) {
    properties[tool.paramName] = {
      type: 'string',
      description: tool.paramDescription || `Value for ${tool.paramName}`,
    };
    required.push(tool.paramName);
  }

  return {
    type: 'function',
    function: {
      name: tool.toolName,
      description: tool.description,
      parameters: {
        type: 'object',
        properties,
        ...(required.length > 0 ? { required } : {}),
      },
    },
  };
}

function loadSavedCustomTools(): CustomTool[] {
  if (typeof window === 'undefined') {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(CUSTOM_TOOLS_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(
      (item): item is CustomTool =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as CustomTool).id === 'string' &&
        typeof (item as CustomTool).name === 'string' &&
        typeof (item as CustomTool).toolName === 'string' &&
        typeof (item as CustomTool).urlTemplate === 'string',
    );
  } catch {
    return [];
  }
}

function saveCustomTools(tools: readonly CustomTool[]): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(CUSTOM_TOOLS_STORAGE_KEY, JSON.stringify(tools));
  } catch {
    // Ignore storage quota errors
  }
}

export interface CustomToolsStoreState {
  readonly customTools: readonly CustomTool[];
  addCustomTool: (input: CreateCustomToolInput) => CustomTool;
  removeCustomTool: (id: string) => void;
  setCustomToolEnabled: (id: string, enabled: boolean) => void;
  findByToolName: (toolName: string) => CustomTool | undefined;
}

export const useCustomToolsStore = create<CustomToolsStoreState>()((set, get) => ({
  customTools: loadSavedCustomTools(),

  addCustomTool: (input) => {
    const existing = get().customTools;
    const baseName = slugifyToolName(input.name);
    let uniqueToolName = baseName;
    let suffix = 2;
    while (existing.some((t) => t.toolName === uniqueToolName)) {
      uniqueToolName = `${baseName}_${String(suffix)}`;
      suffix += 1;
    }

    const detectedParam = extractTemplateParam(input.urlTemplate, input.bodyTemplate ?? '');
    const paramName = input.paramName.trim() || detectedParam || '';

    const created: CustomTool = {
      id: `tool.custom.${uniqueToolName}`,
      name: input.name.trim(),
      toolName: uniqueToolName,
      description: input.description.trim() || `Run custom tool ${input.name.trim()}.`,
      action: input.action,
      urlTemplate: input.urlTemplate.trim(),
      paramName,
      paramDescription: input.paramDescription.trim(),
      bodyTemplate: (input.bodyTemplate ?? '').trim(),
      enabled: true,
      createdAt: Date.now(),
    };

    const next = [...existing, created];
    saveCustomTools(next);
    set({ customTools: next });
    return created;
  },

  removeCustomTool: (id) => {
    const next = get().customTools.filter((t) => t.id !== id);
    saveCustomTools(next);
    set({ customTools: next });
  },

  setCustomToolEnabled: (id, enabled) => {
    const next = get().customTools.map((t) => (t.id === id ? { ...t, enabled } : t));
    saveCustomTools(next);
    set({ customTools: next });
  },

  findByToolName: (toolName) => get().customTools.find((t) => t.toolName === toolName),
}));

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as adapters from '../adapters';
import { useCustomToolsStore } from '../registry';
import { buildSystemPrompt } from './systemPrompt';
import { executeStudioTool, runCustomToolAction, toolRequiresApproval } from './toolRunner';

describe('toolRunner safety & Rust custom HTTP delegation', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useCustomToolsStore.setState({ customTools: [] });
    vi.restoreAllMocks();
  });

  it('always requires user approval for write_file, delete_file, and custom tools', () => {
    expect(toolRequiresApproval('write_file')).toBe(true);
    expect(toolRequiresApproval('delete_file')).toBe(true);

    const created = useCustomToolsStore.getState().addCustomTool({
      name: 'Weather Lookup',
      description: 'Fetch weather text',
      action: 'http_get',
      urlTemplate: 'https://wttr.in/{city}?format=3',
      paramName: 'city',
      paramDescription: 'City name',
    });

    expect(toolRequiresApproval(created.toolName)).toBe(true);
  });

  it('delegates custom HTTP GET and POST tools to Rust customHttpRequest instead of fetch', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const rustSpy = vi.spyOn(adapters, 'customHttpRequest').mockResolvedValue('ok from rust');

    const getTool = useCustomToolsStore.getState().addCustomTool({
      name: 'Public Status',
      description: 'GET status',
      action: 'http_get',
      urlTemplate: 'https://example.com/status/{service}',
      paramName: 'service',
      paramDescription: 'Service name',
    });

    const getOut = await runCustomToolAction(getTool, { service: 'api main' });
    expect(getOut).toBe('ok from rust');
    expect(rustSpy).toHaveBeenCalledWith(
      'https://example.com/status/api%20main',
      'GET',
      undefined,
      undefined,
      undefined,
    );

    const postTool = useCustomToolsStore.getState().addCustomTool({
      name: 'Send Webhook',
      description: 'POST message',
      action: 'http_post',
      urlTemplate: 'https://example.com/hook',
      paramName: 'message',
      paramDescription: 'Message text',
      bodyTemplate: '{"text":"{message}"}',
    });

    const postOut = await runCustomToolAction(postTool, { message: 'hello "world"' });
    expect(postOut).toBe('ok from rust');
    expect(rustSpy).toHaveBeenCalledWith(
      'https://example.com/hook',
      'POST',
      '{"text":"hello \\"world\\""}',
      undefined,
      undefined,
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('system prompt accurately describes approval-gated write and delete instead of read-only', () => {
    const prompt = buildSystemPrompt({
      activeModel: 'test-model',
      allowedFolder: 'D:\\Notes',
      hasSearchKey: false,
      toolsEnabled: true,
      memories: [],
    });

    expect(prompt).not.toContain('You cannot edit or delete files');
    expect(prompt).toContain('create, edit, or delete files inside the connected folder');
    expect(prompt).toContain('Approve');
  });

  it('rejects write_file and delete_file without a Rust single-use approval token', async () => {
    const writeSpy = vi.spyOn(adapters, 'writeFolderFile');
    const delSpy = vi.spyOn(adapters, 'deleteFolderFile');

    await expect(
      executeStudioTool('write_file', { path: 'a.txt', content: 'hi' }, { activeModel: 'm' }),
    ).rejects.toThrow(/single-use approval token/i);

    await expect(
      executeStudioTool('delete_file', { path: 'a.txt' }, { activeModel: 'm' }),
    ).rejects.toThrow(/single-use approval token/i);

    expect(writeSpy).not.toHaveBeenCalled();
    expect(delSpy).not.toHaveBeenCalled();
  });
});

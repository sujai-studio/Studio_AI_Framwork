import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as adapters from '../adapters';
import type { AttachmentPreview } from '../adapters';
import { SAMPLE_MANIFESTS, useRegistryStore } from '../registry';
import { useAppStore } from '../store';
import { AttachmentChips } from './AttachmentChips';
import { ChatPanel } from './ChatPanel';
import { useChatStore } from './useChatStore';

const SAMPLE_TXT: AttachmentPreview = {
  id: 'att_1',
  name: 'report.pdf',
  kind: 'pdf',
  mime: 'application/pdf',
  sizeBytes: 24576,
  sha256: 'abc',
  charCount: 48000,
  truncated: true,
  warnings: ['Extracted text was truncated at 48000 characters.'],
  status: 'staged',
  createdAt: 1,
};

const SAMPLE_IMG: AttachmentPreview = {
  id: 'att_img',
  name: 'diagram.png',
  kind: 'image',
  mime: 'image/png',
  sizeBytes: 51200,
  sha256: 'def',
  charCount: 0,
  truncated: false,
  warnings: [],
  status: 'staged',
  createdAt: 2,
};

describe('Phase 4 Attachments UI & cloud warnings', () => {
  beforeEach(() => {
    window.localStorage.clear();
    Element.prototype.scrollIntoView = vi.fn();
    vi.restoreAllMocks();
    useAppStore.setState({
      isSheetOpen: false,
      cloudConsentByProvider: { 'openai-1': true },
    });
    useRegistryStore.setState({
      manifests: SAMPLE_MANIFESTS,
      providerModels: [
        {
          id: 'gpt-4o',
          name: 'gpt-4o',
          providerId: 'openai-1',
          providerName: 'OpenAI',
          kind: 'openai-compat',
          baseUrl: 'https://api.openai.com/v1',
          isLocal: false,
          capabilities: { tools: true, reasoning: false, vision: true },
        },
      ],
    });
    useChatStore.setState({
      threads: [],
      activeThreadId: null,
      messages: [],
      stagedAttachments: [],
      attachmentError: null,
      activeModel: 'openai-1::gpt-4o',
      isSending: false,
      isStreaming: false,
      pendingApproval: null,
      pendingCloudConsent: null,
      pendingAttachmentCloudConsent: null,
    });
  });

  it('renders chip metadata, truncation/no-vision badges, and calls onRemove', () => {
    const onRemove = vi.fn();
    render(
      <AttachmentChips
        items={[SAMPLE_TXT, SAMPLE_IMG]}
        modelSupportsVision={false}
        onRemove={onRemove}
      />,
    );

    expect(screen.getByText('report.pdf')).toBeVisible();
    expect(screen.getByText('Truncated')).toBeVisible();
    expect(screen.getByText('diagram.png')).toBeVisible();
    expect(screen.getByText('No vision')).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: 'Remove report.pdf' }));
    expect(onRemove).toHaveBeenCalledWith('att_1');
  });

  it('blocks sending an image to a non-vision model', async () => {
    useRegistryStore.setState({
      providerModels: [
        {
          id: 'qwen3:4b',
          name: 'qwen3:4b',
          providerId: 'ollama-local',
          providerName: 'Ollama',
          kind: 'ollama',
          baseUrl: 'http://localhost:11434',
          isLocal: true,
          capabilities: { tools: true, reasoning: true, vision: false },
        },
      ],
    });
    useChatStore.setState({
      activeModel: 'ollama-local::qwen3:4b',
      stagedAttachments: [SAMPLE_IMG],
    });
    const chatSpy = vi.spyOn(adapters, 'chatWithProvider');

    render(<ChatPanel />);
    const input = screen.getByRole('textbox', { name: 'Chat message input' });
    fireEvent.change(input, { target: { value: 'Describe this image' } });
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: false });

    await waitFor(() => {
      expect(screen.getByText(/Selected model does not support images/i)).toBeVisible();
    });
    expect(chatSpy).not.toHaveBeenCalled();
    expect(useChatStore.getState().stagedAttachments).toHaveLength(1);
    expect(input).toHaveValue('Describe this image');
  });

  it('always warns before sending attached files to a cloud model even after prior consent, with no Remember checkbox', async () => {
    const chatSpy = vi.spyOn(adapters, 'chatWithProvider').mockResolvedValue({
      content: 'Summary complete.',
      thinking: '',
      tool_calls: [],
      done_reason: 'stop',
    });
    const commitSpy = vi.spyOn(adapters, 'attachmentCommitToMessage').mockResolvedValue();

    useChatStore.setState({ stagedAttachments: [SAMPLE_TXT, SAMPLE_IMG] });

    render(<ChatPanel />);
    const input = screen.getByRole('textbox', { name: 'Chat message input' });
    fireEvent.change(input, { target: { value: 'Summarize these files' } });
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: false });

    await waitFor(() => {
      expect(screen.getByRole('alertdialog', { name: 'Cloud attachment warning' })).toBeVisible();
    });
    expect(screen.getByText(/report\.pdf \(pdf, 24\.0 KB\)/)).toBeVisible();
    expect(screen.getByText(/diagram\.png \(image, 50\.0 KB\)/)).toBeVisible();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();

    // Cancel preserves draft and staged files
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(
        screen.queryByRole('alertdialog', { name: 'Cloud attachment warning' }),
      ).not.toBeInTheDocument();
    });
    expect(input).toHaveValue('Summarize these files');
    expect(useChatStore.getState().stagedAttachments).toHaveLength(2);
    expect(chatSpy).not.toHaveBeenCalled();

    // Retry send and confirm
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: false });
    await waitFor(() => {
      expect(screen.getByRole('alertdialog', { name: 'Cloud attachment warning' })).toBeVisible();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send files to OpenAI' }));

    await waitFor(() => {
      expect(chatSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          attachmentIds: ['att_1', 'att_img'],
          supportsVision: true,
        }),
        expect.any(Function),
        expect.any(String),
      );
    });
    // localStorage must never hold attachment payloads
    const saved = window.localStorage.getItem('studio-ai.chat-history.v1') ?? '';
    expect(saved).not.toContain('report.pdf');
    expect(saved).not.toContain('att_img');
    expect(commitSpy).not.toHaveBeenCalled(); // skipped outside Tauri runtime (threadId is null)
  });
});

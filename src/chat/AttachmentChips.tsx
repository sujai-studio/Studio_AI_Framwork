import { AlertTriangle, FileCode, FileText, Image as ImageIcon, X } from 'lucide-react';
import type { ReactElement } from 'react';
import { formatAttachmentSize, type AttachmentPreview } from '../adapters';
import './AttachmentChips.css';

function getKindIcon(kind: AttachmentPreview['kind']): typeof FileText {
  if (kind === 'image') {
    return ImageIcon;
  }
  if (kind === 'code') {
    return FileCode;
  }
  return FileText;
}

export interface AttachmentChipsProps {
  readonly items: readonly AttachmentPreview[];
  readonly onRemove?: (id: string) => void;
  readonly modelSupportsVision?: boolean;
}

export function AttachmentChips({
  items,
  onRemove,
  modelSupportsVision = true,
}: AttachmentChipsProps): ReactElement | null {
  if (items.length === 0) {
    return null;
  }

  return (
    <div className="att-chips" role="list" aria-label="Attached files">
      {items.map((item) => {
        const Icon = getKindIcon(item.kind);
        const imageBlocked = item.kind === 'image' && !modelSupportsVision;
        const hasWarning = item.warnings.length > 0 || imageBlocked;
        const tooltip = [
          `${item.name} (${formatAttachmentSize(item.sizeBytes)})`,
          ...item.warnings,
          ...(imageBlocked
            ? [
                'Selected model does not support images. Switch to a vision model or remove this image.',
              ]
            : []),
        ].join('\n');

        return (
          <div
            key={item.id}
            role="listitem"
            title={tooltip}
            className={`att-chip${hasWarning ? ' att-chip--warn' : ''}`}
          >
            <Icon size={13} strokeWidth={1.75} className="att-chip__icon" aria-hidden="true" />
            <span className="att-chip__name">{item.name}</span>
            <span className="att-chip__meta">{formatAttachmentSize(item.sizeBytes)}</span>
            {item.truncated && <span className="att-chip__badge">Truncated</span>}
            {imageBlocked && (
              <span className="att-chip__badge att-chip__badge--warn">No vision</span>
            )}
            {!imageBlocked && item.warnings.length > 0 && (
              <span className="att-chip__badge att-chip__badge--warn">Check</span>
            )}
            {onRemove && (
              <button
                type="button"
                className="att-chip__remove"
                aria-label={`Remove ${item.name}`}
                onClick={() => {
                  onRemove(item.id);
                }}
              >
                <X size={12} strokeWidth={1.75} aria-hidden="true" />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

export interface AttachmentCloudWarningProps {
  readonly providerName: string;
  readonly modelName: string;
  readonly files: readonly AttachmentPreview[];
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}

export function AttachmentCloudWarning({
  providerName,
  modelName,
  files,
  onConfirm,
  onCancel,
}: AttachmentCloudWarningProps): ReactElement {
  return (
    <div className="att-cloud-dialog" role="alertdialog" aria-label="Cloud attachment warning">
      <div className="att-cloud-dialog__head">
        <AlertTriangle
          size={15}
          strokeWidth={1.75}
          className="att-cloud-dialog__icon"
          aria-hidden="true"
        />
        <span>
          You are about to send {String(files.length)} attached file
          {files.length === 1 ? '' : 's'} to <strong>{providerName}</strong> ({modelName}, Cloud).
          This warning is shown every time new files are sent to a cloud model.
        </span>
      </div>
      <ul className="att-cloud-dialog__list">
        {files.map((file) => (
          <li key={file.id}>
            {file.name} ({file.kind}, {formatAttachmentSize(file.sizeBytes)})
          </li>
        ))}
      </ul>
      <div className="att-cloud-dialog__actions">
        <button type="button" className="chat-step__deny" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="chat-step__approve" onClick={onConfirm}>
          Send files to {providerName}
        </button>
      </div>
    </div>
  );
}

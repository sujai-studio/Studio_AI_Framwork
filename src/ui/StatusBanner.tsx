import { AlertCircle, Info } from 'lucide-react';
import type { ReactElement } from 'react';
import './StatusBanner.css';

export type StatusBannerVariant = 'info' | 'warning' | 'error';

export interface StatusBannerProps {
  readonly variant?: StatusBannerVariant;
  readonly message: string;
  readonly actionLabel?: string;
  readonly onAction?: () => void;
}

export function StatusBanner({
  variant = 'info',
  message,
  actionLabel,
  onAction,
}: StatusBannerProps): ReactElement {
  const Icon = variant === 'error' || variant === 'warning' ? AlertCircle : Info;
  const role = variant === 'error' ? 'alert' : 'status';

  return (
    <div
      className={`ui-status-banner ui-status-banner--${variant}`}
      role={role}
      aria-live={variant === 'error' ? 'assertive' : 'polite'}
    >
      <span className="ui-status-banner__content">
        <Icon size={14} strokeWidth={1.75} aria-hidden="true" className="ui-status-banner__icon" />
        <span>{message}</span>
      </span>
      {actionLabel && onAction && (
        <button type="button" className="ui-status-banner__action" onClick={onAction}>
          {actionLabel}
        </button>
      )}
    </div>
  );
}

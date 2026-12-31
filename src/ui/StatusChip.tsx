import { AlertCircle, Check, Circle, Info, MinusCircle } from 'lucide-react';
import type { ReactElement } from 'react';
import './StatusChip.css';

export type StatusChipVariant =
  | 'connected'
  | 'ready'
  | 'active'
  | 'needs-setup'
  | 'offline'
  | 'disabled'
  | 'error'
  | 'info';

export interface StatusChipProps {
  readonly variant: StatusChipVariant;
  readonly label: string;
  readonly className?: string;
}

export function StatusChip({ variant, label, className = '' }: StatusChipProps): ReactElement {
  const Icon =
    variant === 'connected' || variant === 'ready' || variant === 'active'
      ? Check
      : variant === 'error'
        ? AlertCircle
        : variant === 'needs-setup'
          ? Info
          : variant === 'disabled'
            ? MinusCircle
            : Circle;

  return (
    <span
      className={`ui-status-chip ui-status-chip--${variant}${className ? ` ${className}` : ''}`}
    >
      <Icon size={12} strokeWidth={2} aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

import { Check } from 'lucide-react';
import type { ReactElement } from 'react';
import './SavedNotice.css';

export interface SavedNoticeProps {
  readonly visible: boolean;
  readonly label?: string;
}

export function SavedNotice({ visible, label = 'Saved' }: SavedNoticeProps): ReactElement {
  return (
    <span
      className={`ui-saved-notice${visible ? ' ui-saved-notice--visible' : ''}`}
      role="status"
      aria-live="polite"
      aria-hidden={!visible}
    >
      <Check size={13} strokeWidth={2.2} aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

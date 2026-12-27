import type { ReactElement } from 'react';
import type { ManifestType } from '../registry';

export interface DockIconProps {
  name: ManifestType;
}

export function DockIcon({ name }: DockIconProps): ReactElement {
  switch (name) {
    case 'tools':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M14.7 6.3a4 4 0 0 0-5.4 5.4L4 17l3 3 5.3-5.3a4 4 0 0 0 5.4-5.4l-2.3 2.3-2.1-2.1 2.4-2.2Z"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'agents':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="8" r="3.5" stroke="currentColor" strokeWidth="1.75" />
          <path
            d="M5.5 19.5a6.5 6.5 0 0 1 13 0"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'features':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M12 3l2.2 5.3L19.5 10l-5.3 2.2L12 17.5l-2.2-5.3L4.5 10l5.3-1.7L12 3Z"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'models':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect
            x="6"
            y="6"
            width="12"
            height="12"
            rx="3"
            stroke="currentColor"
            strokeWidth="1.75"
          />
          <rect x="10" y="10" width="4" height="4" rx="1" fill="currentColor" />
        </svg>
      );
    case 'memory':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <ellipse cx="12" cy="6.5" rx="6.5" ry="2.5" stroke="currentColor" strokeWidth="1.75" />
          <path
            d="M5.5 6.5v5c0 1.4 2.9 2.5 6.5 2.5s6.5-1.1 6.5-2.5v-5"
            stroke="currentColor"
            strokeWidth="1.75"
          />
          <path
            d="M5.5 11.5v5c0 1.4 2.9 2.5 6.5 2.5s6.5-1.1 6.5-2.5v-5"
            stroke="currentColor"
            strokeWidth="1.75"
          />
        </svg>
      );
  }
}

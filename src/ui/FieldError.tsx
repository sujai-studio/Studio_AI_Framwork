import { AlertCircle } from 'lucide-react';
import type { ReactElement } from 'react';
import './FieldError.css';

export interface FieldErrorProps {
  readonly message: string | null;
  readonly id?: string;
}

export function FieldError({ message, id }: FieldErrorProps): ReactElement | null {
  if (!message) {
    return null;
  }
  return (
    <p id={id} className="ui-field-error" role="alert">
      <AlertCircle size={12} strokeWidth={2} aria-hidden="true" />
      <span>{message}</span>
    </p>
  );
}

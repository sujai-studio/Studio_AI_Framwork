import { AlertCircle, Check, Info, X } from 'lucide-react';
import { useEffect, useRef, type ReactElement } from 'react';
import { useToastStore, type ToastItem } from './useToastStore';
import './ToastViewport.css';

function ToastRow({ item }: { readonly item: ToastItem }): ReactElement {
  const dismissToast = useToastStore((s) => s.dismissToast);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const remainingRef = useRef<number>(item.durationMs ?? 3000);
  const startedAtRef = useRef<number>(Date.now());

  const clearTimer = (): void => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const startTimer = (): void => {
    if (item.variant === 'error' || !item.durationMs) {
      return;
    }
    clearTimer();
    startedAtRef.current = Date.now();
    timerRef.current = setTimeout(
      () => {
        dismissToast(item.id);
      },
      Math.max(200, remainingRef.current),
    );
  };

  useEffect(() => {
    if (item.variant === 'error' || !item.durationMs) {
      return undefined;
    }
    remainingRef.current = item.durationMs;
    startTimer();
    return clearTimer;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id, item.variant, item.durationMs]);

  const Icon = item.variant === 'success' ? Check : item.variant === 'error' ? AlertCircle : Info;

  return (
    <div
      className={`ui-toast ui-toast--${item.variant}`}
      role={item.variant === 'error' ? 'alert' : 'status'}
      onMouseEnter={() => {
        if (item.variant !== 'error' && item.durationMs) {
          remainingRef.current -= Date.now() - startedAtRef.current;
          clearTimer();
        }
      }}
      onMouseLeave={startTimer}
    >
      <Icon size={14} strokeWidth={2} aria-hidden="true" className="ui-toast__icon" />
      <span className="ui-toast__msg">{item.message}</span>
      {item.actionLabel && item.onAction && (
        <button
          type="button"
          className="ui-toast__action"
          onClick={() => {
            item.onAction?.();
            dismissToast(item.id);
          }}
        >
          {item.actionLabel}
        </button>
      )}
      <button
        type="button"
        className="ui-toast__close"
        aria-label="Dismiss notification"
        onClick={() => {
          dismissToast(item.id);
        }}
      >
        <X size={13} strokeWidth={2} aria-hidden="true" />
      </button>
    </div>
  );
}

export function ToastViewport(): ReactElement | null {
  const toasts = useToastStore((s) => s.toasts);
  if (toasts.length === 0) {
    return null;
  }
  return (
    <div className="ui-toast-viewport" aria-label="Notifications" aria-live="polite">
      {toasts.map((item) => (
        <ToastRow key={item.id} item={item} />
      ))}
    </div>
  );
}

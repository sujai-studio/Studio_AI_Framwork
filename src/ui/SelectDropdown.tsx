import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from 'react';
import { createPortal } from 'react-dom';
import './SelectDropdown.css';

export interface SelectOption<T extends string = string> {
  readonly value: T;
  readonly label: string;
}

export interface SelectDropdownProps<T extends string = string> {
  value: T;
  options: readonly SelectOption<T>[];
  ariaLabel: string;
  onChange: (value: T) => void;
  className?: string;
  variant?: 'default' | 'pill' | 'ghost';
  dotKind?: 'local' | 'cloud' | null;
  title?: string;
}

interface MenuCoords {
  top?: number;
  bottom?: number;
  left: number;
  minWidth: number;
}

export function SelectDropdown<T extends string = string>({
  value,
  options,
  ariaLabel,
  onChange,
  className,
  variant = 'default',
  dotKind = null,
  title,
}: SelectDropdownProps<T>): ReactElement {
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [menuCoords, setMenuCoords] = useState<MenuCoords>({ top: 0, left: 0, minWidth: 180 });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const selectedIndex = useMemo(
    () =>
      Math.max(
        0,
        options.findIndex((o) => o.value === value),
      ),
    [options, value],
  );
  const selectedOption = options[selectedIndex];

  const updatePosition = useCallback((): void => {
    const trigger = triggerRef.current;
    if (!trigger) {
      return;
    }
    const rect = trigger.getBoundingClientRect();
    const estimatedHeight = Math.min(280, options.length * 36 + 16);
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpward = spaceBelow < estimatedHeight && rect.top > spaceBelow;
    const composerEl = trigger.closest('.chat-panel__composer, .v2-composer');
    const anchorTop =
      openUpward && composerEl ? Math.min(rect.top, composerEl.getBoundingClientRect().top) : rect.top;

    const minWidth = Math.max(180, rect.width);
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - minWidth - 8));

    if (openUpward) {
      setMenuCoords({
        bottom: Math.max(8, window.innerHeight - anchorTop + 8),
        left,
        minWidth,
      });
    } else {
      setMenuCoords({
        top: Math.min(window.innerHeight - estimatedHeight - 8, rect.bottom + 8),
        left,
        minWidth,
      });
    }
  }, [options.length]);

  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }

    updatePosition();
    setHighlightedIndex(selectedIndex);

    const handlePointerDown = (event: MouseEvent): void => {
      const target = event.target as Node;
      if (
        triggerRef.current &&
        !triggerRef.current.contains(target) &&
        menuRef.current &&
        !menuRef.current.contains(target)
      ) {
        setIsOpen(false);
      }
    };

    const handleWindowChange = (): void => {
      updatePosition();
    };

    const handleDocKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleDocKeyDown);
    window.addEventListener('resize', handleWindowChange);
    window.addEventListener('scroll', handleWindowChange, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleDocKeyDown);
      window.removeEventListener('resize', handleWindowChange);
      window.removeEventListener('scroll', handleWindowChange, true);
    };
  }, [isOpen, selectedIndex, updatePosition]);

  const selectByIndex = (index: number): void => {
    const opt = options[index];
    if (opt) {
      onChange(opt.value);
    }
    setIsOpen(false);
    triggerRef.current?.focus();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (options.length === 0) {
      return;
    }

    if (event.key === 'Escape') {
      if (isOpen) {
        event.preventDefault();
        setIsOpen(false);
        triggerRef.current?.focus();
      }
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        return;
      }
      setHighlightedIndex((prev) => (prev + 1) % options.length);
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        return;
      }
      setHighlightedIndex((prev) => (prev - 1 + options.length) % options.length);
      return;
    }

    if (event.key === 'Home' && isOpen) {
      event.preventDefault();
      setHighlightedIndex(0);
      return;
    }

    if (event.key === 'End' && isOpen) {
      event.preventDefault();
      setHighlightedIndex(options.length - 1);
      return;
    }

    if ((event.key === 'Enter' || event.key === ' ') && isOpen) {
      event.preventDefault();
      selectByIndex(highlightedIndex);
    }
  };

  const rootClasses = [
    'ui-select',
    variant === 'pill' ? 'ui-select--pill' : variant === 'ghost' ? 'ui-select--ghost' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={rootClasses}>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        title={title}
        className="ui-select__trigger"
        onClick={() => {
          setIsOpen((prev) => !prev);
        }}
        onKeyDown={handleKeyDown}
      >
        {dotKind && (
          <span className={`ui-select__dot ui-select__dot--${dotKind}`} aria-hidden="true" />
        )}
        <span className="ui-select__value">{selectedOption?.label ?? ''}</span>
        <svg
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={`ui-select__chevron${isOpen ? ' ui-select__chevron--open' : ''}`}
        >
          <path
            d="M6 9l6 6 6-6"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {isOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            aria-label={ariaLabel}
            className="ui-select__menu"
            style={{
              ...(menuCoords.top !== undefined ? { top: `${String(menuCoords.top)}px` } : {}),
              ...(menuCoords.bottom !== undefined ? { bottom: `${String(menuCoords.bottom)}px` } : {}),
              left: `${String(menuCoords.left)}px`,
              minWidth: `${String(menuCoords.minWidth)}px`,
            }}
          >
            {options.map((opt, index) => {
              const isSelected = opt.value === value;
              const isActive = index === highlightedIndex;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`ui-select__option${isActive ? ' ui-select__option--active' : ''}`}
                  onMouseEnter={() => {
                    setHighlightedIndex(index);
                  }}
                  onClick={() => {
                    selectByIndex(index);
                  }}
                >
                  <span>{opt.label}</span>
                  {isSelected && (
                    <svg
                      width="13"
                      height="13"
                      viewBox="0 0 24 24"
                      fill="none"
                      aria-hidden="true"
                      className="ui-select__tick"
                    >
                      <path
                        d="M5 12.5l4.5 4.5L19 7"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  )}
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </div>
  );
}

import { useEffect, useRef, type MouseEvent, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { overlayOpen } from './overlay';
import { useDimmed, usePhone, usePullDown, useSlideOut } from './phone';

// What an amount can count. A task keeps its own word if it has another.
export const UNITS = ['문제', '쪽', '강', '장', '개', '단어'];

export function IconButton({
  label,
  children,
  onClick,
  className = '',
  disabled = false,
  title = label,
}: {
  label: string;
  children: ReactNode;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
  className?: string;
  disabled?: boolean;
  /** What it says when it is pointed at, where that is more than its name. */
  title?: string;
}) {
  return (
    <button
      type="button"
      className={`icon-button ${className}`}
      aria-label={label}
      title={title}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  );
}
export function Modal({
  title,
  onClose,
  children,
  className = '',
  size,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  /** How wide the sheet is; a small form's width when left out. */
  size?: 'confirm' | 'form' | 'guide' | 'settings';
}) {
  const ref = useRef<HTMLDivElement>(null),
    top = useRef<HTMLElement>(null),
    close = useRef(onClose),
    phone = usePhone();
  close.current = onClose;
  // On a phone it is a sheet: pulled down by its top, and gone the way it came.
  usePullDown(top, ref, onClose, phone);
  useSlideOut(ref, phone);
  useDimmed(phone);
  useEffect(() => {
    const old = document.activeElement as HTMLElement | null;
    const panel = ref.current;
    // The close button comes first in the markup; typing should start in the first field instead.
    // Not on the note about a kept draft either: its button throws the draft away.
    const first =
      panel?.querySelector<HTMLElement>(
        '.modal-body :is(input, select, button):not(.draft-note *)',
      ) ?? panel?.querySelector<HTMLElement>('button');
    // A field for a day or a time would open what is chosen from, over the rest.
    (first?.matches('.date-input, .time-field') ? panel : first)?.focus();
    const key = (e: KeyboardEvent) => {
      // A menu open on top takes Escape for itself.
      if (e.key === 'Escape' && !overlayOpen()) close.current();
      if (e.key === 'Tab') {
        const els = Array.from(
          panel?.querySelectorAll<HTMLElement>(
            'button:not(:disabled),input:not(:disabled),textarea,select,a[href]',
          ) || [],
        );
        const first = els[0],
          last = els.at(-1);
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('keydown', key);
      old?.focus();
    };
  }, []);
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !overlayOpen()) onClose();
      }}
    >
      <div
        ref={ref}
        className={`modal ${className}`}
        data-size={size}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
      >
        <header ref={top}>
          <h2>{title}</h2>
          <IconButton label="닫기" onClick={onClose}>
            <X />
          </IconButton>
        </header>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}
/** Shown at the top of a form that opened with what was typed into it last time. */
export function DraftNote({ reset }: { reset: () => void }) {
  return (
    <p className="draft-note" role="status">
      저장하지 않고 닫았던 내용을 불러왔어요.
      <button type="button" className="text-button" onClick={reset}>
        지우고 처음부터
      </button>
    </p>
  );
}

/** A large line with the one word it is about marked in the app's own colour. */
export function Marked({ text, word }: { text: string; word?: string }) {
  const at = word ? text.indexOf(word) : -1;
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <mark className={at ? 'pt' : 'pt first'}>{word}</mark>
      {text.slice(at + word!.length)}
    </>
  );
}

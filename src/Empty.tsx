import type { ReactNode } from 'react';

/**
 * Where there is nothing: one line about it, a few words, and the way to begin, over the pale
 * shapes of what will stand there.
 */
export default function Empty({
  title,
  children,
  action,
  onAction,
  rows = 0,
  small,
}: {
  title: ReactNode;
  children?: ReactNode;
  action?: string;
  onAction?: () => void;
  /** How many pale rows to draw under the words. */
  rows?: number;
  /** In a column beside the main screen: the words alone, at the size of the lists there. */
  small?: boolean;
}) {
  return (
    <div className={`empty${small ? ' small' : ''}`}>
      <b>{title}</b>
      {children && <p>{children}</p>}
      {action && (
        <button type="button" className="empty-go" onClick={onAction}>
          {action}
        </button>
      )}
      {rows > 0 && (
        <div className="empty-rows" aria-hidden="true">
          {Array.from({ length: rows }, (_, index) => (
            <span key={index}>
              <i />
              <s />
              <s />
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

import type { MouseEvent } from 'react';
import { Icon } from './icons';

export type PhoneTab = 'today' | 'tasks' | 'calendar' | 'stats';

const tabs: [PhoneTab, string][] = [
  ['today', '오늘'],
  ['tasks', '업무'],
  ['calendar', '달력'],
  ['stats', '통계'],
];

/**
 * A phone's way around the app: the screens along the bottom, the project list behind "더보기",
 * and one round button for adding something.
 */
export default function PhoneNav({
  tab,
  more,
  onTab,
  onMore,
  onAdd,
}: {
  tab: PhoneTab | null;
  /** 더보기, or a page opened from it, is what is shown. */
  more: boolean;
  onTab: (tab: PhoneTab) => void;
  onMore: () => void;
  /** Opens the list of things to add, at the button. */
  onAdd: (event: MouseEvent) => void;
}) {
  return (
    <>
      <button className="phone-add" aria-label="추가" aria-haspopup="menu" onClick={onAdd}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 5v14M5 12h14" />
        </svg>
      </button>
      <nav className="phone-tabs" aria-label="화면 전환">
        {tabs.map(([id, label]) => (
          <button key={id} aria-current={tab === id ? 'page' : undefined} onClick={() => onTab(id)}>
            <Icon name={id} size={24} lit={tab === id} />
            {label}
          </button>
        ))}
        <button aria-current={more ? 'page' : undefined} onClick={onMore}>
          <Icon name="more" size={24} lit={more} />
          더보기
        </button>
      </nav>
    </>
  );
}

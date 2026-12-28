import type { CSSProperties, ReactNode } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { guessPicture, Picture } from './pictures';

// What a first task might be: each is written down by a tap on it.
const FIRST = {
  study: ['기말 범위 훑어보기', '토익 단어 30개', '밤식빵 사러 다녀오기'],
  work: ['거래처에 답장하기', '이번 주 할 일 정리하기', '밤식빵 사러 다녀오기'],
};
const pc = (color: string) => ({ '--pc': color }) as CSSProperties;
const COLOURS = ['#4f83cc', '#8a74cb', '#d79127'];

/**
 * Where there is nothing: one line about it, a few words, and the way to begin. Where tasks go,
 * a few to begin with; where there is nothing to be begun, a row of capsules over the words.
 */
export default function Empty({
  title,
  children,
  action,
  onAction,
  first,
  onFirst,
  caps,
  small,
}: {
  title: ReactNode;
  children?: ReactNode;
  action?: string;
  onAction?: () => void;
  /** Which first tasks to offer, and what a tap on one does with its name. */
  first?: 'study' | 'work';
  onFirst?: (title?: string) => void;
  /** Words to find the capsules' pictures by. */
  caps?: string[];
  /** In a column beside the main screen: the words alone, at the size of the lists there. */
  small?: boolean;
}) {
  return (
    <div className={`empty${small ? ' small' : ''}`}>
      {caps && (
        <div className="empty-caps" aria-hidden="true">
          {caps.map((word, index) => (
            <i className="pc" key={word} style={pc(COLOURS[index % COLOURS.length])}>
              <Picture name={guessPicture(word)} size={18} />
            </i>
          ))}
        </div>
      )}
      <b>{title}</b>
      {children && <p>{children}</p>}
      {action && (
        <button type="button" className="empty-go" onClick={onAction}>
          {action}
        </button>
      )}
      {first && onFirst && (
        <>
          <p className="empty-hint" id="empty-first">
            예를 들면
          </p>
          <ul className="empty-first" aria-labelledby="empty-first">
            {FIRST[first].map((task, index) => (
              <li key={task}>
                <button type="button" onClick={() => onFirst(task)}>
                  <i className="pc" style={pc(COLOURS[index % COLOURS.length])} aria-hidden="true">
                    <Picture name={guessPicture(task)} size={16} />
                  </i>
                  <span>{task}</span>
                  <Plus size={18} aria-hidden="true" />
                </button>
              </li>
            ))}
            <li>
              <button type="button" className="own" onClick={() => onFirst()}>
                <i aria-hidden="true">
                  <Pencil size={16} />
                </i>
                <span>직접 적기</span>
                <Plus size={18} aria-hidden="true" />
              </button>
            </li>
          </ul>
        </>
      )}
    </div>
  );
}

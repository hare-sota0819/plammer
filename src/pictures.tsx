import { useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import {
  chosenMark,
  chosenPicture,
  guessPicture,
  NO_PICTURE,
  pictureLabel,
  picturePath,
  PICTURES,
} from './picture-list';
import './icons.css';

export { guessPicture, projectPicture } from './picture-list';

/** One picture in the colour of the words around it; nothing for ''. Always beside the name it
    stands for, so it is never read out. */
export function Picture({ name, size = 20 }: { name: string; size?: number }) {
  const path = picturePath(name);
  return path ? (
    <svg className="picture" viewBox="0 0 256 256" width={size} height={size} aria-hidden="true">
      <path stroke="none" d={path} />
    </svg>
  ) : null;
}

const GROUPS = [
  ['공부', PICTURES.study],
  ['일', PICTURES.work],
  ['생활', PICTURES.life],
] as const;

/** Which picture a project has: the row says it, and opens every other under it. */
export function PicturePicker({
  mark,
  name,
  color,
  onChange,
}: {
  mark: string;
  /** The project's name as it stands: until one is chosen, the picture follows it. */
  name: string;
  color: string;
  onChange: (mark: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const chosen = chosenPicture(mark),
    guess = guessPicture(name),
    shown = chosen ?? guess;
  const option = (
    label: string,
    value: string,
    on: boolean,
    content: ReactNode,
    follows = false,
  ) => (
    <button
      type="button"
      key={label}
      // The one the name calls for, while it is left to the name.
      className={follows ? 'follows' : undefined}
      aria-label={`그림 ${label}`}
      aria-pressed={on}
      tabIndex={on ? 0 : -1}
      title={label}
      onClick={() => onChange(value)}
    >
      {content}
    </button>
  );
  // Sixty stops for Tab would be a wall: it stops at the one chosen, and the arrows go on from there.
  const arrows = (event: KeyboardEvent<HTMLElement>) => {
    const all = [...event.currentTarget.querySelectorAll('button')],
      from = event.target as HTMLButtonElement,
      at = all.indexOf(from);
    if (at < 0) return;
    const top = (button: HTMLElement) => button.getBoundingClientRect().top,
      left = (button: HTMLElement) => button.getBoundingClientRect().left;
    let next: HTMLElement | undefined;
    if (event.key === 'ArrowRight') next = all[at + 1];
    else if (event.key === 'ArrowLeft') next = all[at - 1];
    else if (event.key === 'ArrowDown')
      next = all.find((b) => top(b) > top(from) && left(b) >= left(from) - 1);
    else if (event.key === 'ArrowUp')
      next = all.reverse().find((b) => top(b) < top(from) && left(b) <= left(from) + 1);
    else return;
    event.preventDefault();
    next?.focus();
  };
  return (
    <div className="picture-pick pc" style={{ '--pc': color } as CSSProperties}>
      <button
        type="button"
        className="picture-now"
        aria-label={`그림 고르기, 지금 ${pictureLabel(shown) || '없음'}`}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <i>
          <Picture name={shown} size={22} />
        </i>
        <span>{pictureLabel(shown) || '없음'}</span>
        {chosen === null && guess && <small>이름에 맞춰 골랐어요</small>}
        <ChevronDown size={18} aria-hidden="true" />
      </button>
      {open && (
        <div className="picture-all" onKeyDown={arrows}>
          <div className="picture-ways">
            {option(
              '자동',
              // The shapes of earlier versions all mean the same now.
              mark.startsWith(NO_PICTURE) ? 'square' : mark,
              chosen === null,
              '이름에 맞춰 자동',
            )}
            {option('없음', NO_PICTURE, chosen === '', '없음')}
          </div>
          {GROUPS.map(([label, pictures]) => (
            <div className="picture-grid" key={label} role="group" aria-label={label}>
              {pictures.map(([picture, title]) =>
                option(
                  title,
                  chosenMark(picture),
                  picture === chosen,
                  <Picture name={picture} size={24} />,
                  chosen === null && picture === guess,
                ),
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

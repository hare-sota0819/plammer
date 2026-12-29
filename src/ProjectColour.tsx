import { useState, type CSSProperties } from 'react';
import { Plus } from 'lucide-react';
import { ColourPanel } from './ColourPanel';
import { Picture } from './pictures';
import { MORE_COLOURS, PROJECT_COLOURS } from './utils';

const pc = (color: string) => ({ '--pc': color }) as CSSProperties;
const COLOURS = [...PROJECT_COLOURS, ...MORE_COLOURS],
  NAMES = [
    '보라',
    '파랑',
    '초록',
    '주황',
    '분홍',
    '회색',
    '다홍',
    '청록',
    '자주',
    '올리브',
    '남색',
    '갈색',
  ];

/** The twelve colours to press, and behind the + any other. */
export function ProjectColourPicker({
  value,
  name,
  picture,
  onChange,
}: {
  value: string;
  /** The project's name as it stands and its picture: what the colour is shown carrying is the
      picture, or the name's first letter where there is none. */
  name: string;
  picture: string;
  onChange: (colour: string) => void;
}) {
  const [open, setOpen] = useState(false),
    // The last colour from outside them stays in the row while the dialog is open.
    [own, setOwn] = useState(COLOURS.includes(value) ? '' : value);
  const pick = (colour: string) => {
    if (!COLOURS.includes(colour)) setOwn(colour);
    if (colour !== value) onChange(colour);
  };
  const extra = COLOURS.includes(value) ? own : value;
  const swatch = (colour: string, label: string) => (
    <button
      type="button"
      className="pc"
      key={label}
      aria-label={`색상 ${label}`}
      aria-pressed={colour === value}
      title={label}
      style={pc(colour)}
      onClick={() => pick(colour)}
    />
  );
  const carried = picture ? <Picture name={picture} /> : [...name.trim()][0] || '가';
  return (
    <>
      <div className="color-options" role="group" aria-label="프로젝트 색상">
        {COLOURS.map((colour, i) => swatch(colour, NAMES[i]))}
        {extra && swatch(extra, extra)}
        <button
          type="button"
          className="color-more"
          aria-label="직접 고르기"
          aria-expanded={open}
          title="직접 고르기"
          onClick={() => setOpen(!open)}
        >
          <Plus size={16} aria-hidden="true" />
        </button>
      </div>
      {open && (
        <ColourPanel
          value={value}
          onChange={pick}
          look={
            // As the day draws it: focused, and still only planned.
            <span className="color-look pc" style={pc(value)} aria-hidden="true">
              <b className="full">{carried}</b>
              <b>{carried}</b>
            </span>
          }
        />
      )}
    </>
  );
}

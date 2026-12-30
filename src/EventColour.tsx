import { useState, type CSSProperties } from 'react';
import { Plus } from 'lucide-react';
import { Appointment } from './Capsule';
import { ColourPanel } from './ColourPanel';
import { EVENT_COLOURS } from './own-events';

/** The eleven colours Google Calendar offers for an event, in the order it offers them. */
export const GOOGLE_COLOURS = [
  '#d50000',
  '#e67c73',
  '#f4511e',
  '#f6bf26',
  '#33b679',
  '#0b8043',
  '#039be5',
  '#3f51b5',
  '#7986cb',
  '#8e24aa',
  '#616161',
];
const pc = (color: string) => ({ '--pc': color }) as CSSProperties,
  // How many of the colours made for other events stand in the row.
  KEPT = 5;

/**
 * What an event is coloured in: as its calendar or its project is, one of a row, one that was
 * already made for another event, or behind the + any other.
 */
export default function EventColour({
  value,
  plain,
  plainName,
  google,
  made,
  disabled,
  onChange,
}: {
  /** Its own colour; '' while it goes by its calendar's or its project's. */
  value: string;
  plain: string;
  plainName: string;
  /** Google's colours are offered instead of the app's. */
  google: boolean;
  /** Colours of the user's own that other events have, the newest first. */
  made: string[];
  disabled?: boolean;
  onChange: (colour: string) => void;
}) {
  const [open, setOpen] = useState(false),
    row = (google ? GOOGLE_COLOURS : EVENT_COLOURS).filter((colour) => colour !== plain),
    // The last one from outside the row stays in it while the card is open.
    [own, setOwn] = useState(value);
  const pick = (colour: string) => {
    if (colour) setOwn(colour);
    onChange(colour);
  };
  const more = [...new Set([value, own, ...made])]
    .filter((colour) => colour && colour !== plain && !row.includes(colour))
    .slice(0, KEPT);
  const swatch = (colour: string, label: string, chosen = colour) => (
    <button
      type="button"
      key={label}
      role="radio"
      aria-checked={value === chosen}
      aria-label={label}
      title={chosen ? undefined : label}
      className="pc"
      style={pc(colour)}
      disabled={disabled}
      onClick={() => pick(chosen)}
    />
  );
  return (
    <>
      <div className="item-colours" role="radiogroup" aria-label="일정 색">
        {swatch(plain, plainName, '')}
        {row.map((colour, index) => swatch(colour, `${index + 1}번째 색`))}
        {more.map((colour) => swatch(colour, colour))}
        <button
          type="button"
          className="color-more"
          aria-label="직접 고르기"
          aria-expanded={open}
          title="직접 고르기"
          disabled={disabled}
          onClick={() => setOpen(!open)}
        >
          <Plus size={13} aria-hidden="true" />
        </button>
      </div>
      {open && (
        <ColourPanel
          value={value || plain}
          onChange={pick}
          look={
            // As the day draws it: focused on, and still only put down.
            <span className="color-look pc" style={pc(value || plain)} aria-hidden="true">
              <b className="full">
                <Appointment />
              </b>
              <b>
                <Appointment />
              </b>
            </span>
          }
        />
      )}
    </>
  );
}

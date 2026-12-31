import type { ReactNode } from 'react';
import Fill from './Fill';
import { pictureSpot, waterline } from './day-layout';
import './capsule.css';

/** 0 to 1 from a name: which water a thing has, so that it keeps it from one day to the next. */
export function turnOf(key: string) {
  let hash = 7;
  for (const letter of key) hash = (hash * 31 + letter.codePointAt(0)!) % 9973;
  return hash / 9973;
}

/**
 * What a capsule of the day holds: its picture, and the time spent on it as water that comes down
 * from the top. `share` is how much of it is done. While it is being timed the surface never quite
 * reaches the end, so there is always one to see. The picture is drawn twice, and the water shows
 * the one meant for it.
 */
export default function Capsule({
  share,
  height,
  live = false,
  running = false,
  picture,
  turn,
  knock,
  end,
}: {
  share: number;
  height: number;
  /** Being timed, or paused in the middle of it. */
  live?: boolean;
  running?: boolean;
  picture?: ReactNode;
  turn: number;
  /** A change of it knocks the water. */
  knock?: unknown;
  /** Where its plan ended, when more was spent on it: a cut across it, and the rest under it. */
  end?: number;
}) {
  const at = waterline(share, height, live),
    top = pictureSpot(end ?? height, at);
  return (
    <>
      {picture && (
        <b className="cap-picture" style={{ top }} aria-hidden="true">
          {picture}
        </b>
      )}
      {at > 0 && (
        <Fill
          dir="down"
          level={at / height}
          running={running}
          turn={turn}
          knock={knock}
          // Begun this moment, with nothing in it yet: the first of it is seen to come.
          rise={live && share * height < 10}
        />
      )}
      {at > 0 && picture && (
        <span
          className="cap-ink"
          style={{ clipPath: `inset(0 0 ${Math.max(0, height - at)}px)` }}
          aria-hidden="true"
        >
          <b className="cap-picture" style={{ top }}>
            {picture}
          </b>
        </span>
      )}
      {end !== undefined && <i className="cap-end" style={{ top: end }} aria-hidden="true" />}
    </>
  );
}

/** A thing from somebody's calendar. (Phosphor Icons, calendar-blank, fill.) */
export const Appointment = () => (
  <svg className="picture" viewBox="0 0 256 256" width="20" height="20" aria-hidden="true">
    <path d="M208,32H184V24a8,8,0,0,0-16,0v8H88V24a8,8,0,0,0-16,0v8H48A16,16,0,0,0,32,48V208a16,16,0,0,0,16,16H208a16,16,0,0,0,16-16V48A16,16,0,0,0,208,32Zm0,48H48V48H72v8a8,8,0,0,0,16,0V48h80v8a8,8,0,0,0,16,0V48h24Z" />
  </svg>
);

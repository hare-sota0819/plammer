import { useState } from 'react';

/**
 * A clock's digits. Counting on by a second they simply change; when the time itself is changed,
 * by adding five minutes to it, the ones that differ roll in.
 */
export default function Digits({
  text,
  seconds,
  className,
}: {
  text: string;
  seconds: number;
  className: string;
}) {
  const [last, setLast] = useState({ text, seconds, changed: 0, rolled: [] as number[] });
  if (last.text !== text) {
    const jump = Math.abs(seconds - last.seconds) > 5 && text.length === last.text.length;
    setLast({
      text,
      seconds,
      changed: last.changed + (jump ? 1 : 0),
      rolled: jump
        ? [...text].flatMap((letter, i) => (letter === last.text[i] ? [] : [i]))
        : last.rolled,
    });
  }
  return (
    <strong className={className}>
      {[...text].map((letter, i) =>
        last.rolled.includes(i) ? (
          <i className="roll" key={`${i}:${last.changed}`}>
            {letter}
          </i>
        ) : (
          letter
        ),
      )}
    </strong>
  );
}

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { hello } from './greeting';
import './hello.css';

// How far a long name may shrink the line before it is let onto a second one.
const LEAST = 0.62;

/** The highlighter the app's mark is made with. */
export function Pen({ className = '' }: { className?: string }) {
  return (
    <svg className={`pen ${className}`} viewBox="-30 -84 60 96" aria-hidden="true">
      <g transform="rotate(40)">
        <path
          className="pen-body"
          d="M-12-73.5a6.5 6.5 0 0 1 6.5-6.5h11a6.5 6.5 0 0 1 6.5 6.5V-28L7-12H-7l-5-16z"
        />
        <rect className="pen-seam" x="-12" y="-64" width="24" height="1.6" />
        <rect className="pen-band" x="-12" y="-40" width="24" height="9" />
        <path className="pen-tip" d="M-5.6-12H5.6v8.4L-5.6 2z" />
      </g>
    </svg>
  );
}

/**
 * The first line anyone reads here. It asks who they are, and as the name is typed the marked
 * word becomes the name and the question a greeting. The mark is drawn as far as the name goes,
 * with the pen lying where it stopped.
 */
export default function Hello({
  name,
  hour = new Date().getHours(),
  level = 1,
}: {
  name: string;
  hour?: number;
  level?: 1 | 2;
}) {
  // Whether a name has stood here: once it has, an emptied field is asked about differently.
  const [before, setBefore] = useState(false);
  const said = hello(name, before, hour);
  useEffect(() => {
    if (said.kind === 'greet') setBefore(true);
  }, [said.kind]);
  const box = useRef<HTMLSpanElement>(null),
    ghost = useRef<HTMLSpanElement>(null),
    pen = useRef<HTMLSpanElement>(null);
  const [fit, setFit] = useState({ scale: 1, width: 0, wraps: false });
  useLayoutEffect(() => {
    const measure = () => {
      const [word, tail] = ghost.current!.children,
        room = box.current!.clientWidth,
        // The mark's own margins are not the ghost's.
        full = word.getBoundingClientRect().width + tail.getBoundingClientRect().width + 3,
        scale = Math.min(1, room / full);
      setFit(
        scale < LEAST
          ? { scale: LEAST, width: 0, wraps: true }
          : { scale, width: word.getBoundingClientRect().width * scale, wraps: false },
      );
      // The pen is about two full-sized letters across, whatever size the name is written at.
      const size = parseFloat(getComputedStyle(box.current!.parentElement!).fontSize),
        end = word.getBoundingClientRect().width * Math.max(scale, LEAST) + size * 1.95;
      pen.current?.style.setProperty('--in', `${Math.max(0, Math.round(end - room))}px`);
    };
    measure();
    // The typeface may come in after the first look at it.
    void document.fonts?.ready.then(() => ghost.current && measure());
    const observer = new ResizeObserver(measure);
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, [said.word, said.tail]);
  // Each letter gives the pen a small push, as a hand would.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    pen.current?.animate(
      [
        { transform: 'translate(-7px, 2px) rotate(-5deg)' },
        { transform: 'translate(2px, -1px) rotate(2deg)', offset: 0.6 },
        { transform: 'none' },
      ],
      { duration: 260, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
    );
  }, [said.word]);
  const Tag = `h${level}` as 'h1' | 'h2';
  return (
    <Tag
      className={`hello ${said.kind}${fit.wraps ? ' wraps' : ''}`}
      tabIndex={-1}
      aria-label={`${said.word}${said.tail} ${said.line}`}
      style={{ '--fit': fit.scale } as React.CSSProperties}
    >
      <span className="hello-first" ref={box} aria-hidden="true">
        <span className="hello-ghost" ref={ghost}>
          <span>{said.word}</span>
          <span>{said.tail}</span>
        </span>
        <mark
          className="hello-word"
          style={fit.wraps ? undefined : { width: fit.width || undefined }}
        >
          {said.word}
        </mark>
        <span className="hello-pen" ref={pen}>
          <Pen />
        </span>
        <span className="hello-tail" key={said.tail}>
          {said.tail}
        </span>
      </span>
      <span className="hello-second" key={said.line} aria-hidden="true">
        {[...said.line].map((letter, index) => (
          <i key={index} style={{ '--i': index } as React.CSSProperties}>
            {letter}
          </i>
        ))}
      </span>
    </Tag>
  );
}

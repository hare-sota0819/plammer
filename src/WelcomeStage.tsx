import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Check, Pause, Play, RotateCcw } from 'lucide-react';
import Capsule, { turnOf } from './Capsule';
import Layers from './Layers';
import { guessPicture, Picture } from './pictures';
import { clock, span } from './utils';

// The first run's pictures: one part of the app to a page, drawn with the app's own parts.

const pc = (color: string) => ({ '--pc': color }) as CSSProperties;
const BLUE = '#4f83cc',
  GREEN = '#2d9c75',
  GOLD = '#d79127',
  VIOLET = '#8a74cb';
type Use = '' | 'study' | 'work';

type Row = [at: string, until: string, long: string, picture: string, color: string, title: string];
const DAYS: Record<'study' | 'work', Row[]> = {
  study: [
    ['09:00', '10:00', '1시간', '수학', BLUE, '라플라스 변환 3장'],
    ['10:30', '12:00', '1시간 30분', '회로', GREEN, 'RLC 회로 과제'],
    ['14:00', '14:30', '30분', '영어', VIOLET, '토익 단어 30개'],
    ['16:00', '17:00', '1시간', '밤식빵', GOLD, '밤식빵 사러 다녀오기'],
  ],
  work: [
    ['09:00', '10:00', '1시간', '거래처', GREEN, '거래처 견적 정리'],
    ['10:30', '12:00', '1시간 30분', '밤식빵', GOLD, '밤식빵 신제품 원가표'],
    ['14:00', '14:30', '30분', '회의', BLUE, '납품 일정 통화'],
    ['16:00', '17:00', '1시간', '계약', VIOLET, '계약서 검토'],
  ],
};

/** A day as the app draws one: its capsules come down onto it one after another. */
export function DayStage({ use }: { use: Use }) {
  const rows = DAYS[use || 'study'];
  return (
    <div className="stage-day" aria-hidden="true">
      {rows.map(([at, until, long, picture, color, title], index) => {
        const height = long === '30분' ? 56 : long === '1시간' ? 84 : 116,
          done = index === 0 ? 1 : index === 1 ? 0.45 : 0;
        return (
          <div
            className={`wd-row pc${done === 1 ? ' done' : ''}`}
            key={at}
            style={{ ...pc(color), '--i': index } as CSSProperties}
          >
            <time>{at}</time>
            <span className="cap" style={{ height }}>
              <Capsule
                share={done}
                height={height}
                live={done > 0 && done < 1}
                running={done > 0 && done < 1}
                turn={turnOf(at + title)}
                picture={<Picture name={guessPicture(picture)} size={20} />}
              />
            </span>
            <p>
              <small>
                {at} – {until} · {long}
              </small>
              <strong>{title}</strong>
              {done > 0 && <em>{done === 1 ? '1시간 집중' : '지금 집중 중 · 41분'}</em>}
            </p>
            <s>{done === 1 && <Check size={14} strokeWidth={3} />}</s>
          </div>
        );
      })}
    </div>
  );
}

const LENGTH = 30 * 60,
  SHOWN = 3400;
/**
 * The timer to try: pressed, half an hour goes by in a little over three seconds, and its water
 * comes down the capsule as it does in the app.
 */
export function WaterStage({
  use,
  onDone,
  height = 212,
}: {
  use: Use;
  onDone: () => void;
  /** How tall the capsule stands. */
  height?: number;
}) {
  const [gone, setGone] = useState(0),
    [running, setRunning] = useState(false);
  const at = useRef(0),
    told = useRef(onDone);
  told.current = onDone;
  useEffect(() => {
    if (!running) return;
    let frame = 0,
      last = performance.now();
    const step = (now: number) => {
      at.current = Math.min(1, at.current + (now - last) / SHOWN);
      last = now;
      setGone(at.current);
      if (at.current < 1) frame = requestAnimationFrame(step);
      else {
        setRunning(false);
        told.current();
      }
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [running]);
  const done = gone >= 1,
    title = use === 'work' ? '거래처 견적 정리' : '기말 오답 정리',
    spent = Math.round(gone * LENGTH);
  return (
    <div className="stage-water">
      <div className="sw-row pc num" style={pc(use === 'work' ? GREEN : BLUE)} aria-hidden="true">
        <time>15:00</time>
        <time>15:30</time>
        <span className="cap" style={{ height }}>
          <Capsule
            share={gone}
            height={height}
            live={gone > 0 && !done}
            running={running}
            turn={0.32}
            knock={done}
            picture={<Picture name={guessPicture(use === 'work' ? '거래처' : '수학')} size={30} />}
          />
        </span>
        <p>
          <small>15:00 – 15:30 · 30분</small>
          <strong>{title}</strong>
          <em className={gone > 0 ? 'on' : ''}>
            {done ? '30분 집중' : gone > 0 ? `${span(Math.max(60, spent))} 집중` : '아직 시작 전'}
          </em>
        </p>
      </div>
      <div className="sw-bar">
        <span className="num">
          <strong>{clock(LENGTH - spent)}</strong>
          <small>{done ? '끝났어요' : running ? '집중 중' : gone > 0 ? '잠시 멈춤' : '30분'}</small>
        </span>
        <button
          type="button"
          className={running ? 'on' : ''}
          aria-label={done ? '다시 해 보기' : running ? '멈추기' : '시작해 보기'}
          onClick={() => {
            if (done) {
              at.current = 0;
              setGone(0);
            }
            setRunning(!running);
          }}
        >
          {done ? (
            <RotateCcw size={22} strokeWidth={2.4} />
          ) : running ? (
            <Pause size={22} fill="currentColor" strokeWidth={0} />
          ) : (
            <Play size={22} fill="currentColor" strokeWidth={0} />
          )}
        </button>
      </div>
    </div>
  );
}

const HUES = [BLUE, GOLD, GREEN];
/** This month with its days' water rising: more on a day more was done on. */
export function MonthStage() {
  const now = new Date(),
    first = new Date(now.getFullYear(), now.getMonth(), 1).getDay(),
    last = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  // As if the month had been lived in up to its last week, whatever day it is.
  const today = Math.max(now.getDate(), 24);
  return (
    <div className="stage-month num" aria-hidden="true">
      <p>
        {[...'일월화수목금토'].map((day) => (
          <span key={day}>{day}</span>
        ))}
      </p>
      <div>
        {Array.from({ length: Math.ceil((first + last) / 7) * 7 }, (_, index) => {
          const date = index - first + 1,
            inside = date > 0 && date <= last,
            // A month nobody made up on the spot: uneven, with days off.
            minutes =
              !inside || date > today || (date * 5) % 7 === 3
                ? 0
                : 36 + ((date * 47 + (date % 4) * 38) % 196);
          return (
            <span
              key={index}
              className={date === today ? 'today' : ''}
              style={{ '--i': index } as CSSProperties}
            >
              {minutes > 0 && (
                <Layers
                  height={100}
                  share={0.14 + (minutes / 232) * 0.62}
                  layers={HUES.slice(0, 1 + (date % 3)).map((_, part) => ({
                    id: String(part),
                    color: HUES[(date + part) % 3],
                    seconds: 60 + ((date * 13 + part * 29) % 50),
                  }))}
                />
              )}
              {inside && <b>{date}</b>}
            </span>
          );
        })}
      </div>
    </div>
  );
}

/** The app among the others on a phone's home screen. */
export function HomeStage() {
  return (
    <div className="stage-home" aria-hidden="true">
      {Array.from({ length: 12 }, (_, index) =>
        index === 5 ? (
          <span key={index} className="ours">
            <img src="./icons/icon-180.png" alt="" />
            {__APP_NAME__}
          </span>
        ) : (
          <span key={index}>
            <i />
          </span>
        ),
      )}
    </div>
  );
}

/** Another program's window, with the small timer still over it. */
export function AwayStage() {
  return (
    <div className="stage-away" aria-hidden="true">
      <div className="sa-window">
        <p>
          <i />
          <i />
          <i />
        </p>
        {[62, 88, 80, 46, 0, 84, 90, 38].map((width, index) => (
          <s key={index} style={{ width: `${width}%` }} />
        ))}
      </div>
      <div className="sa-mini num">
        <i />
        <strong>18:42</strong>
      </div>
    </div>
  );
}

import { Fragment, useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { ArrowLeft, Check, LoaderCircle, Target, X } from 'lucide-react';
import type { Snapshot } from './types';
import { errors, dayKey, goalCountdown } from './utils';
import { GoogleConnect } from './GoogleSettings';
import { deviceName, isMac } from './platform';
import { isWeb, usePhone } from './phone';
import { DateRow } from './PhoneField';
import { cleanName } from './greeting';
import Hello from './Hello';
import { AwayStage, DayStage, HomeStage, MonthStage, WaterStage } from './WelcomeStage';
import { guessPicture, Picture } from './pictures';
import { Marked } from './ui';
import './onboarding.css';

const api = window.focusdesk;

export type WelcomeProfile = {
  username: string;
  goalName: string;
  goalDate: string;
  goalEndDate: string;
  useMode: 'study' | 'work';
};

/** Goals to start from on a phone: a tap fills the name in. */
const GOALS = ['기말고사', '토익 시험', '프로젝트 마감', '밤식빵 가게 여는 날'];

const DAY = 86400000;
/**
 * The weeks from this one to the goal's, with the days still to go marked the way a pen marks
 * them on a paper calendar. Far goals leave out the weeks in between.
 */
function GoalDays({ goal }: { goal: string }) {
  const now = new Date(),
    today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12),
    first = new Date(today.getTime() - today.getDay() * DAY),
    from = dayKey(today),
    to = goal >= from ? goal : '';
  const [y, m, d] = to ? to.split('-').map(Number) : [0, 0, 0],
    weeks = to
      ? Math.floor(Math.round((new Date(y, m - 1, d, 12).getTime() - first.getTime()) / DAY) / 7) +
        1
      : 1;
  // Four weeks fit; past that the first two and the last are shown, with a gap between.
  const shown =
    weeks > 4
      ? [0, 1, -1, weeks - 1]
      : Array.from({ length: Math.max(2, weeks) }, (_, week) => week);
  return (
    <div className="goal-days num" aria-hidden="true">
      <p>
        {[...'일월화수목금토'].map((day) => (
          <span key={day}>{day}</span>
        ))}
      </p>
      {shown.map((week) =>
        week < 0 ? (
          <i key="gap" />
        ) : (
          <p key={week}>
            {Array.from({ length: 7 }, (_, index) => {
              // The month is said where one begins, and where the weeks between were left out.
              const date = new Date(first.getTime() + (week * 7 + index) * DAY),
                key = dayKey(date);
              const marked = to ? key >= from && key <= to : key === from;
              return (
                <span
                  key={key}
                  className={`${marked ? 'on' : ''}${key === from ? ' from' : ''}${key === (to || from) ? ' to' : ''}`}
                >
                  <b>
                    {date.getDate() === 1 ||
                    (index === 0 && (week === 0 || (shown[2] < 0 && week > 1)))
                      ? `${date.getMonth() + 1}/${date.getDate()}`
                      : date.getDate()}
                  </b>
                </span>
              );
            })}
          </p>
        ),
      )}
    </div>
  );
}

type Step = 'name' | 'use' | 'goal' | 'calendar' | 'day' | 'water' | 'month' | 'home' | 'away';
/** What the app does, one thing to a page: a line, a few words, and the thing itself to look at. */
const FEATURES: Partial<Record<Step, { title: string; mark: string; words: string }>> = {
  day: {
    title: '하루가 캡슐로 놓여요',
    mark: '캡슐',
    words: '할 일에 시간을 정해 두면 차례로 놓여요. 오래 걸리는 일일수록 길어요.',
  },
  water: {
    title: '집중한 만큼 물이 차요',
    mark: '물',
    words: '재생을 눌러 보세요. 30분을 3초로 줄여 드릴게요.',
  },
  month: {
    title: '쌓인 시간은 달력에 남아요',
    mark: '달력',
    words: '많이 한 날일수록 높이 차올라요. 날짜를 누르면 그날로 돌아가요.',
  },
  home: {
    title: '홈 화면에 두면 앱이 돼요',
    mark: '앱',
    words:
      '공유 메뉴에서 ‘홈 화면에 추가’를 골라 주세요. 기록은 연 곳에만 남으니 먼저 옮겨 두세요.',
  },
  away: {
    title: '창을 닫아도 시간은 가요',
    mark: '시간',
    words: `작은 타이머가 다른 창 위에 남아 있어요. 기록은 이 ${deviceName} 안에만 저장돼요.`,
  },
};
/** Each sentence is kept in one piece where it fits, so that none is broken off at its last word. */
const Sentences = ({ text }: { text: string }) => (
  <>
    {text.split(/(?<=\.) /).map((sentence) => (
      <Fragment key={sentence}>
        <span>{sentence}</span>{' '}
      </Fragment>
    ))}
  </>
);
/** Whether there is a side to the words to put a drawing on. */
const WIDE = '(min-width: 900px)';
function useWide() {
  const [wide, setWide] = useState(() => matchMedia(WIDE).matches);
  useEffect(() => {
    const media = matchMedia(WIDE),
      update = () => setWide(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return wide;
}
/** Opened from the home screen, it is an app already. */
const installed = () =>
  matchMedia('(display-mode: standalone)').matches ||
  (navigator as { standalone?: boolean }).standalone === true;

export default function Onboarding({
  data,
  onFinish,
}: {
  data: Snapshot;
  onFinish: (profile: WelcomeProfile) => Promise<void>;
}) {
  const preferences = data.settings,
    phone = usePhone(),
    wide = useWide();
  // The calendar this computer can connect: Apple's on a Mac, Google's elsewhere. A build that
  // can connect neither skips the question.
  const calendar = isMac
    ? data.apple.available
      ? 'apple'
      : null
    : data.google.available
      ? 'google'
      : null;
  // The questions first, then what the app does.
  const steps: Step[] = [
    'name',
    'use',
    'goal',
    ...(calendar ? (['calendar'] as const) : []),
    'day',
    'water',
    'month',
    ...(isWeb ? (phone && !installed() ? (['home'] as const) : []) : (['away'] as const)),
  ];
  const calendarConnected =
    calendar === 'apple'
      ? data.settings.appleEnabled
      : !!data.settings.googleEnabled && data.google.connected;
  const [at, setAt] = useState(0),
    [username, setUsername] = useState(preferences.username || ''),
    [goalName, setGoalName] = useState(preferences.goalName || ''),
    [goalDate, setGoalDate] = useState(preferences.goalDate || ''),
    [goalEnd, setGoalEnd] = useState(preferences.goalEndDate || ''),
    [useMode, setUseMode] = useState<'' | 'study' | 'work'>(preferences.useMode),
    [tried, setTried] = useState(false),
    [connecting, setConnecting] = useState(false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const content = useRef<HTMLElement>(null),
    field = useRef<HTMLInputElement>(null),
    saving = useRef(false);
  const step = steps[Math.min(at, steps.length - 1)],
    last = at >= steps.length - 1,
    feature = FEATURES[step];
  const name = cleanName(username),
    // A name long enough to break the line is not said again in it.
    called = name.length <= 10 ? `${name.replace(/(.)님$/, '$1')}님` : '';
  const goalValid = (!goalName.trim() && !goalDate) || (!!goalName.trim() && !!goalDate);
  useEffect(() => {
    content.current?.scrollTo({ top: 0 });
    // A page is read out from its first line; only a question to be typed into takes the keys.
    content.current
      ?.querySelector<HTMLElement>(step === 'name' || step === 'goal' ? 'input' : 'h1,h2')
      ?.focus({ preventScroll: true });
  }, [step]);
  const go = (by: number) => {
    setError('');
    setAt(at + by);
  };
  const skipGoal = () => {
    setGoalName('');
    setGoalDate('');
    setGoalEnd('');
    go(1);
  };
  async function next(event?: FormEvent) {
    event?.preventDefault();
    if (saving.current || !name || (step === 'use' && !useMode) || (step === 'goal' && !goalValid))
      return;
    if (!last) return go(1);
    if (!useMode) return;
    setError('');
    saving.current = true;
    setBusy(true);
    try {
      await onFinish({
        username: name,
        goalName: goalName.trim(),
        goalDate,
        // A last day kept from before only stands while it is after the goal's day.
        goalEndDate: goalDate && goalEnd > goalDate ? goalEnd : '',
        useMode,
      });
    } catch (error) {
      setError(errors(error));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  const stage =
    step === 'day' ? (
      <DayStage use={useMode} />
    ) : step === 'water' ? (
      <WaterStage use={useMode} onDone={() => setTried(true)} />
    ) : step === 'month' ? (
      <MonthStage />
    ) : step === 'home' ? (
      <HomeStage />
    ) : step === 'away' ? (
      <AwayStage />
    ) : null;
  const modes = [
    {
      id: 'study' as const,
      title: '공부',
      words: '과목과 시험. 분량과 회독까지 세어 둬요.',
      marks: ['수학', '화학', '영어', '회로'],
      colors: ['#4f83cc', '#8a74cb', '#d79127', '#2d9c75'],
    },
    {
      id: 'work' as const,
      title: '일',
      words: '업무와 프로젝트. 마감과 중요도 순으로 줄을 세워요.',
      marks: ['거래처', '밤식빵', '회의', '계약'],
      colors: ['#2d9c75', '#d79127', '#4f83cc', '#8a74cb'],
    },
  ];
  return (
    <div className={`onboarding-shell step-${step}${feature ? ' showing' : ' asking'}`}>
      <header className="welcome-titlebar">
        <span>{__APP_NAME__}</span>
      </header>
      <form className="welcome-form" onSubmit={(event) => void next(event)}>
        <div className="welcome-top">
          {at > 0 ? (
            <button
              type="button"
              className="welcome-prev"
              aria-label="이전"
              disabled={busy}
              onClick={() => go(-1)}
            >
              <ArrowLeft size={20} />
            </button>
          ) : (
            <b className="welcome-mark">{__APP_NAME__}</b>
          )}
          <div
            className="welcome-bar"
            role="progressbar"
            aria-label="첫 실행 설정"
            aria-valuemin={1}
            aria-valuemax={steps.length}
            aria-valuenow={at + 1}
          >
            {/* One piece to a page: how many there are is seen at once. */}
            {steps.map((id, index) => (
              <i key={id} className={index <= at ? 'on' : ''} />
            ))}
          </div>
          {step === 'goal' ? (
            <button type="button" className="welcome-skip" onClick={skipGoal}>
              나중에
            </button>
          ) : feature && !last ? (
            <button type="button" className="welcome-skip" onClick={() => setAt(steps.length - 1)}>
              건너뛰기
            </button>
          ) : null}
        </div>
        <main className="welcome-content" ref={content} key={step}>
          {step === 'name' ? (
            <section className="welcome-hello">
              <Hello name={username} />
              <div className="hello-field">
                <input
                  ref={field}
                  aria-label="이름"
                  required
                  maxLength={40}
                  autoComplete="nickname"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="next"
                  placeholder="이름이나 별명"
                  value={username}
                  onChange={(event) => setUsername(event.target.value.replace(/^\s*@+/, ''))}
                />
                {username && (
                  <button
                    type="button"
                    aria-label="이름 지우기"
                    onClick={() => {
                      setUsername('');
                      field.current?.focus();
                    }}
                  >
                    <X size={16} strokeWidth={2.4} />
                  </button>
                )}
              </div>
              <p>앱에서 이렇게 불러 드려요. 언제든 바꿀 수 있어요.</p>
            </section>
          ) : step === 'use' ? (
            <section className="welcome-fields">
              <h1 tabIndex={-1}>
                {called && (
                  <>
                    {called}은
                    <br />
                  </>
                )}
                <mark className="pt first">어디</mark>에 쓰실 건가요?
              </h1>
              <p>고른 쪽에 맞춰 준비해 둘게요. 나중에 바꿔도 돼요.</p>
              <div className="welcome-modes" role="group" aria-label="사용 방식">
                {modes.map((mode) => (
                  <button
                    type="button"
                    key={mode.id}
                    aria-pressed={useMode === mode.id}
                    onClick={() => setUseMode(mode.id)}
                  >
                    <span className="mode-caps" aria-hidden="true">
                      {mode.marks.map((mark, index) => (
                        <b
                          key={mark}
                          className="pc"
                          style={{ '--pc': mode.colors[index], '--i': index } as CSSProperties}
                        >
                          <Picture name={guessPicture(mark)} size={18} />
                        </b>
                      ))}
                    </span>
                    <strong>{mode.title}</strong>
                    <span className="mode-words">{mode.words}</span>
                    <i>
                      <Check size={14} strokeWidth={3.2} />
                    </i>
                  </button>
                ))}
              </div>
            </section>
          ) : step === 'goal' ? (
            <section className="welcome-fields">
              <h1 tabIndex={-1}>
                손꼽아 기다리는
                <br />
                <mark className="pt first">날</mark>이 있나요?
              </h1>
              <p>시험이나 마감처럼요. 며칠 남았는지 대신 세어 둘게요.</p>
              <label className="field">
                <span>무슨 날인가요?</span>
                <input
                  aria-label="목표명"
                  maxLength={60}
                  placeholder={phone ? '무슨 날인가요?' : '예: 밤식빵 가게 여는 날'}
                  value={goalName}
                  onChange={(event) => setGoalName(event.target.value)}
                />
              </label>
              {phone && (
                <div className="welcome-goals">
                  {GOALS.map((goal) => (
                    <button
                      type="button"
                      key={goal}
                      aria-pressed={goalName === goal}
                      onClick={() => setGoalName(goalName === goal ? '' : goal)}
                    >
                      {goal}
                    </button>
                  ))}
                </div>
              )}
              <div className={phone ? 'field-rows' : 'goal-when'}>
                <DateRow
                  label="목표 날짜"
                  title="언제인가요?"
                  icon={<Target size={20} />}
                  empty="날짜 고르기"
                  required={!!goalName.trim()}
                  value={goalDate}
                  onChange={setGoalDate}
                />
                {!phone && goalName.trim() && goalDate && (
                  <b className="goal-left">
                    {goalCountdown(goalDate, dayKey(new Date()), goalEnd)}
                  </b>
                )}
              </div>
              {phone && goalName.trim() && goalDate ? (
                <div className="goal-preview">
                  <strong>{goalName.trim()}</strong>
                  <b>{goalCountdown(goalDate, dayKey(new Date()), goalEnd)}</b>
                </div>
              ) : null}
              {!goalValid && (
                <p className="form-hint">
                  {goalDate ? '무슨 날인지도 적어 주세요.' : '날짜까지 골라야 셀 수 있어요.'}
                </p>
              )}
              <GoalDays goal={goalDate} />
            </section>
          ) : step === 'calendar' ? (
            <section className="welcome-fields">
              <h1 tabIndex={-1}>
                {calendar === 'apple' ? 'Apple ' : 'Google '}
                <mark className="pt">캘린더</mark>도
                <br />
                같이 볼까요?
              </h1>
              <p>
                {calendar === 'apple'
                  ? '캘린더 일정이 하루에 함께 놓이고, 업무 시간을 캘린더에 예약할 수 있어요.'
                  : '캘린더 일정이 하루에 함께 놓이고, 시간 계획을 Google 캘린더에도 넣을 수 있어요.'}
              </p>
              <div className="welcome-calendar">
                {calendarConnected ? (
                  <p className="welcome-connected" role="status">
                    <Check size={14} />
                    <b>연결했어요.</b>
                    {calendar === 'google' && data.google.account && (
                      <span>{data.google.account}</span>
                    )}
                  </p>
                ) : calendar === 'google' ? (
                  <GoogleConnect data={data} label="Google 계정으로 연결" onError={setError} />
                ) : (
                  <button
                    type="button"
                    className="primary"
                    disabled={connecting}
                    onClick={() => {
                      setError('');
                      setConnecting(true);
                      // macOS asks for permission to the calendars on the first connection.
                      api
                        .command('apple:connect')
                        .then(() => api.command('settings:update', { appleEnabled: true }))
                        .then(() => api.command('apple:sync').catch(() => undefined))
                        .catch((error) => setError(errors(error)))
                        .finally(() => setConnecting(false));
                    }}
                  >
                    {connecting ? <LoaderCircle size={15} className="spin" /> : null}
                    {connecting ? '연결하는 중…' : 'Apple 캘린더 연결'}
                  </button>
                )}
              </div>
              <p className="form-hint">
                {calendar === 'apple'
                  ? '미리 알림 목록과 보여 줄 캘린더는 설정 및 연동에서 고를 수 있어요.'
                  : '보여 줄 캘린더는 설정 → Google 캘린더에서 고를 수 있어요. 나중에 연결해도 돼요.'}
              </p>
            </section>
          ) : (
            feature && (
              <section className="welcome-feature">
                {!wide && <div className="welcome-stage">{stage}</div>}
                <h1 tabIndex={-1}>
                  <Marked text={feature.title} word={feature.mark} />
                </h1>
                <p aria-live="polite">
                  <Sentences
                    text={step === 'water' && tried ? '30분을 3초 만에 끝내셨네요.' : feature.words}
                  />
                </p>
              </section>
            )
          )}
        </main>
        <footer className="welcome-footer">
          {error && (
            <p className="field-error" role="alert">
              {error}
            </p>
          )}
          <div>
            {step === 'calendar' && !calendarConnected && (
              <button
                type="button"
                className="muted-button"
                onClick={() => {
                  if (data.google.waiting) void api.command('google:cancel');
                  go(1);
                }}
              >
                나중에 연결
              </button>
            )}
            <button
              className="primary"
              disabled={
                busy ||
                !name ||
                (step === 'use' && !useMode) ||
                (step === 'goal' && !goalValid) ||
                (step === 'calendar' && (data.google.waiting || connecting))
              }
            >
              {busy ? <LoaderCircle size={15} className="spin" /> : null}
              {last ? `${called ? `${called}의 ` : ''}하루 열기` : '다음'}
            </button>
          </div>
        </footer>
      </form>
      {wide && feature && (
        <aside className="welcome-side" key={step}>
          <div className="welcome-stage">{stage}</div>
        </aside>
      )}
    </div>
  );
}

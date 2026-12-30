import { useEffect, useMemo, useRef, useState } from 'react';
import { useDraft } from './draft';
import { arrangeProjects } from './order';
import { usePhone } from './phone';
import type { Session, Snapshot } from './types';
import { formatDuration } from './statistics';
import { Modal } from './ui';
import { errors, recordDay, segments } from './utils';
import { reportText, weekOf, weeklyReport, type Week } from './weekly-report';
import './weekly-report.css';

/** What a report was turned into by hand; `written` is false while it reads as it was made. */
const AS_MADE = { written: false, text: '', time: false };
const NAMES = { this: '이번 주', last: '지난주' };
type Written = typeof AS_MADE;

/** This moment's records, the session that is being timed among them, as the statistics count it. */
function recordsAt(data: Snapshot, now: number) {
  const { timer } = data,
    parts = segments(timer, now).filter((part) => part.end > part.start);
  const live: Session[] =
    timer && parts.length
      ? [
          {
            ...timer,
            endedAt: parts[parts.length - 1].end,
            seconds: parts.reduce((sum, part) => sum + (part.end - part.start) / 1000, 0),
            segments: parts,
            stepId: timer.stepId || '',
            stepTitle: '',
          },
        ]
      : [];
  return {
    ...data,
    projects: arrangeProjects(data.projects, data.settings.projectSort),
    sessions: [...live, ...data.sessions],
  };
}

/** A draft of the weekly report, to be put right by hand and copied into a messenger or a mail. */
export default function WeeklyReport({
  data,
  now,
  close,
  onCopy,
  onError,
}: {
  data: Snapshot;
  now: number;
  close: () => void;
  onCopy: (text: string) => Promise<unknown>;
  onError: (message: string) => void;
}) {
  const phone = usePhone(),
    area = useRef<HTMLTextAreaElement>(null);
  // Made once, when it is opened: it does not change under the hands of whoever is writing in it.
  const [source] = useState(() => recordsAt(data, now)),
    [today] = useState(() => recordDay(now));
  const reports = useMemo(
    () => ({
      this: weeklyReport(source, { week: 'this', today }),
      last: weeklyReport(source, { week: 'last', today }),
    }),
    [source, today],
  );
  const begin = (week: Week) => weekOf(today, source.settings.weekStart, week).from,
    drafts = {
      this: useDraft<Written>(`report:${begin('this')}`, AS_MADE),
      last: useDraft<Written>(`report:${begin('last')}`, AS_MADE),
    };
  const [week, setWeek] = useState<Week>(() =>
      // A week in which nothing was done yet is not the one to report on.
      !drafts.this.value.written &&
      !reports.this.projects.some((one) => one.done.length || one.doing.length) &&
      reports.last.projects.length
        ? 'last'
        : 'this',
    ),
    [showTime, setShowTime] = useState(false),
    // Weeks whose report was made anew over what had been written.
    [anew, setAnew] = useState<Week[]>([]),
    // What was written before that, to go back to.
    [before, setBefore] = useState<(Written & { week: Week }) | null>(null);
  const draft = drafts[week],
    written = draft.value.written && !anew.includes(week),
    time = written ? draft.value.time : showTime,
    made = reportText(reports[week], { showTime: time }),
    text = written ? draft.value.text : made,
    empty = !written && !reports[week].projects.length;
  const keep = () => written && setBefore({ ...draft.value, week });
  const turnTo = (to: Week) => {
    if (to === week) return;
    keep();
    setShowTime(time);
    setWeek(to);
  };
  const turnTime = (on: boolean) => {
    keep();
    setShowTime(on);
    setAnew([...anew, week]);
  };
  const write = (next: string) => {
    setShowTime(time);
    setAnew(anew.filter((one) => one !== week));
    draft.set(next === made && !written ? AS_MADE : { written: true, text: next, time });
  };
  const goBack = () => {
    if (!before) return;
    const { week: to, ...then } = before;
    // What was written in between is not lost for it either.
    setBefore(written && to === week ? { ...draft.value, week } : null);
    drafts[to].set(then);
    setAnew(anew.filter((one) => one !== to));
    setWeek(to);
  };
  // Another report is read from its top.
  useEffect(() => {
    if (area.current) area.current.scrollTop = 0;
  }, [week, time]);
  const share = () =>
    void navigator.share({ text }).catch((error: Error) => {
      // Closing the list of apps is no failure.
      if (error.name !== 'AbortError') onError(errors(error));
    });
  const back = before && !(before.week === week && written && before.text === text);
  return (
    <Modal title="주간보고 초안" size="form" className="report" onClose={close}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void onCopy(text);
        }}
      >
        <div className="report-choice">
          <div className="segmented" role="group" aria-label="보고할 주">
            {(['this', 'last'] as const).map((id) => (
              <button key={id} type="button" aria-pressed={week === id} onClick={() => turnTo(id)}>
                {NAMES[id]}
              </button>
            ))}
          </div>
          <label className="study-toggle">
            걸린 시간 보이기
            <input
              type="checkbox"
              checked={time}
              disabled={empty}
              onChange={(event) => turnTime(event.target.checked)}
            />
          </label>
        </div>
        {back ? (
          <p className="draft-note" role="status">
            {before.week === week
              ? '초안을 새로 만들었어요.'
              : `${NAMES[before.week]} 글은 고친 그대로 있어요.`}
            <button type="button" className="text-button" onClick={goBack}>
              고친 글로 되돌리기
            </button>
          </p>
        ) : (
          written &&
          draft.restored && (
            <p className="draft-note" role="status">
              전에 고친 글을 불러왔어요.
              <button type="button" className="text-button" onClick={draft.reset}>
                지우고 처음부터
              </button>
            </p>
          )
        )}
        {empty ? (
          <p className="report-empty">{NAMES[week]}에 끝냈거나 집중한 업무가 없어요.</p>
        ) : (
          <div className="field">
            <textarea
              ref={area}
              aria-label="주간보고 내용"
              spellCheck={false}
              value={text}
              onChange={(event) => write(event.target.value)}
            />
          </div>
        )}
        {reports[week].unnamed >= 60 && (
          <p className="form-hint report-left">
            이름 없는 집중 {formatDuration(reports[week].unnamed)}은 넣지 않았어요. 이름을 붙이면
            들어가요.
          </p>
        )}
        <div className="modal-actions">
          {phone && 'share' in navigator && (
            <button
              type="button"
              className="secondary"
              disabled={!text.trim() || empty}
              onClick={share}
            >
              공유
            </button>
          )}
          <button className="primary" disabled={!text.trim() || empty}>
            복사
          </button>
        </div>
      </form>
    </Modal>
  );
}

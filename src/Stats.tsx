import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { FileText } from 'lucide-react';
import type { Done, Project, Session, Snapshot, SpaceRecords, Task } from './types';
import {
  activeDays,
  aiMarkdown,
  aiSummary,
  goalOn,
  goalProgress,
  keptPlans,
  secondsBetween,
  sessionsCsv,
  shiftDay,
  streak,
  studyDay,
  studyDayStart,
  summarize,
} from './statistics';
import {
  completionDay,
  daysBetween,
  errors,
  fromDay,
  projectTitle,
  segments,
  span,
  withColours,
} from './utils';
import { usePhone, useSwipe } from './phone';
import ViewHead from './ViewHead';
import { SpacePicker } from './Spaces';
import { DayLines, Rise } from './StatsDrawings';
import { isLoose, isSubject, LOOSE_KEY, projectIn, taskIn, withSubjects } from './subjects';
import Layers from './Layers';
import './features.css';
import './stats.css';

const api = window.focusdesk;
const RANGES = [
  { days: 7, label: '7일' },
  { days: 30, label: '30일' },
  { days: 84, label: '12주' },
];
const pc = (color: string) => ({ '--pc': color }) as CSSProperties;
const WEEKDAYS = ['월', '화', '수', '목', '금', '토', '일'];
const DAY = 24 * 3600000;
const shortName = (key: string) => `${Number(key.slice(5, 7))}월 ${Number(key.slice(8))}일`;
const dayName = (key: string) =>
  `${shortName(key)} ${WEEKDAYS[(fromDay(key).getDay() + 6) % 7]}요일`;

export default function Stats({
  data,
  now,
  tools,
  onToast,
  onError,
  openReport,
  openDay,
}: {
  data: Snapshot;
  now: number;
  tools: ReactNode;
  onToast: (message: string) => void;
  onError: (message: string) => void;
  openReport: () => void;
  openDay: (day: string) => void;
}) {
  const [range, setRange] = useState(7),
    // How many periods back.
    [back, setBack] = useState(0);
  const startHour = data.settings.dayStartHour,
    today = studyDay(now, startHour);
  // The spaces that are counted: the open one comes with every snapshot, the others are read when
  // they are chosen. They do not change while they are closed.
  const { current: openId, stats: chosen, list: spaces } = data.spaces;
  const [others, setOthers] = useState<SpaceRecords[]>([]);
  const choose = (ids: string[]) =>
    void api
      .command<SpaceRecords[]>('space:stats', { ids })
      .then(setOthers, (error) => onError(errors(error)));
  useEffect(() => {
    if (chosen.some((id) => id !== openId)) choose(chosen);
    else setOthers([]);
  }, [openId]);
  // Several spaces as one: what they hold is told apart by the space it is in, and a project's
  // name says which space it belongs to.
  const scope = useMemo(() => {
    if (chosen.length === 1 && chosen[0] === openId)
      return { ...withSubjects(data), spaceOf: new Map<string, string>() };
    const parts: SpaceRecords[] = spaces.flatMap((space) =>
      !chosen.includes(space.id)
        ? []
        : space.id === openId
          ? [
              {
                ...space,
                projects: data.projects,
                tasks: data.tasks,
                subjects: data.subjects,
                eventProject: data.eventProject,
                sessions: data.sessions,
                dones: data.dones,
              },
            ]
          : others.filter((other) => other.id === space.id).map(withColours),
    );
    const projects: Project[] = [],
      tasks: Task[] = [],
      sessions: Session[] = [],
      dones: Done[] = [],
      spaceOf = new Map<string, string>();
    for (const part of parts.map(withSubjects)) {
      const key = (id: string) => `${part.id}/${id}`;
      for (const project of part.projects) {
        projects.push({ ...project, id: key(project.id) });
        spaceOf.set(key(project.id), part.name);
      }
      for (const task of part.tasks)
        tasks.push({ ...task, id: key(task.id), projectId: key(task.projectId) });
      for (const session of part.sessions)
        sessions.push({ ...session, id: key(session.id), taskId: key(session.taskId) });
      dones.push(...part.dones);
    }
    sessions.sort((a, b) => b.startedAt - a.startedAt);
    return { projects, tasks, sessions, dones, plans: [], spaceOf };
  }, [
    data.sessions,
    data.tasks,
    data.subjects,
    data.plans,
    data.dones,
    data.projects,
    others,
    chosen.join('|'),
    openId,
  ]);
  const several = scope.spaceOf.size > 0;
  // The session being timed counts too, refreshed once a minute. Exports stay limited to finished sessions.
  const minute = Math.floor(now / 60000) * 60000;
  const source = useMemo(() => {
    const parts = segments(data.timer, minute).filter((part) => part.end > part.start);
    if (!data.timer || !parts.length || !chosen.includes(openId)) return scope;
    const live: Session = {
      id: 'live',
      taskId: several ? `${openId}/${data.timer.taskId}` : data.timer.taskId,
      mode: data.timer.mode,
      targetSeconds: data.timer.targetSeconds,
      startedAt: parts[0].start,
      endedAt: parts[parts.length - 1].end,
      seconds: parts.reduce((sum, part) => sum + (part.end - part.start) / 1000, 0),
      segments: parts,
      stepId: data.timer.stepId || '',
      stepTitle: '',
    };
    return { ...scope, sessions: [live, ...scope.sessions] };
  }, [scope, data.timer?.id, data.timer?.status, minute]);
  // The period looked at: the last days up to now, or as many days further back.
  const to = shiftDay(today, -back * range),
    from = shiftDay(to, -(range - 1)),
    first = useMemo(() => [...activeDays(source.sessions, startHour)].sort()[0] || today, [source]);
  const view = useMemo(() => {
    const current = summarize(source, from, to, startHour),
      streakDays = streak(activeDays(source.sessions, startHour), today),
      begins = studyDayStart(from, startHour),
      until = back ? studyDayStart(shiftDay(to, 1), startHour) : minute + 60000,
      length = range * DAY;
    // The period before, up to the same moment in it, so that a day half gone is not held
    // against a whole one.
    const at = (day: number, offset: number) =>
      Math.min(begins + (day + 1) * DAY, until) - offset * length;
    const sums = (offset: number) =>
      current.days.map((_, day) =>
        secondsBetween(source.sessions, begins - offset * length, at(day, offset)),
      );
    const now = sums(0),
      before = sums(1);
    const parts = source.sessions.flatMap((session) =>
      session.segments
        .filter((part) => part.end > begins && part.start < until)
        .map((part) => ({ ...part, session })),
    );
    return { current, streakDays, now, before, parts };
  }, [source, range, back, today, startHour]);
  // Someone who began this month is not shown the empty weeks before: the drawings start at the
  // first record, with a week at the least. Nor are they compared with a time before the app.
  const skipped = Math.max(0, Math.min(range - 7, daysBetween(from, first))),
    compared = first <= shiftDay(from, -range);
  const { current, now: soFar, before } = view,
    total = current.totalSeconds,
    difference = total - before[before.length - 1];
  // A finger turns the days to the stretch before them, and back.
  const phone = usePhone(),
    lines = useRef<HTMLElement>(null);
  useSwipe(
    lines,
    (step) => {
      if (step < 0 ? from > first : back > 0) setBack(back - step);
    },
    phone,
  );
  const [lit, setLit] = useState<string>(),
    [by, setBy] = useState<'project' | 'task' | 'tag'>('project'),
    [pointed, setPointed] = useState<string>();
  const projectOf = (id: string) => source.projects.find((project) => project.id === id);
  // What the time went to, by whichever of the three is asked for.
  const rows = useMemo(() => {
    if (by === 'project')
      return current.byProject.map((item) => ({
        ...item,
        project: item.id,
        small: several ? scope.spaceOf.get(item.id) : '',
        unnamed: item.id.split('/').at(-1) === LOOSE_KEY,
      }));
    if (by === 'tag')
      return current.byTag.map((item) => ({
        id: item.tag,
        name: `#${item.tag}`,
        color: '',
        seconds: item.seconds,
        project: '',
        small: '',
        unnamed: false,
      }));
    const start = studyDayStart(from, startHour),
      end = studyDayStart(shiftDay(to, 1), startHour),
      sums = new Map<string, number>(),
      // Events that go by one name are one thing to spend time on: a class on two days a week, say.
      named = new Map<string, string>(),
      whole = (id: string) => {
        const task = taskIn(source, id);
        if (!isSubject(task)) return id;
        const name = `${task.projectId}\n${task.title}`;
        if (!named.has(name)) named.set(name, id);
        return named.get(name)!;
      };
    for (const session of source.sessions) {
      const seconds = secondsBetween([session], start, end),
        id = whole(session.taskId);
      if (seconds > 0) sums.set(id, (sums.get(id) || 0) + seconds);
    }
    return [...sums]
      .sort((a, b) => b[1] - a[1])
      .map(([id, seconds]) => {
        const task = taskIn(source, id),
          project = projectIn(source, task);
        return {
          id,
          name: task?.title || '지운 업무',
          color: project?.color || '#9aaaac',
          seconds,
          project: task?.projectId || '',
          small: projectTitle(project),
          unnamed: isLoose(task),
        };
      });
  }, [current, by, source]);
  const shownRows = rows.slice(0, 8);
  // How many tasks were finished on each day, every time of one that repeats among them.
  const finished = useMemo(() => {
    const days = new Map<string, number>(),
      add = (day: string) => day && days.set(day, (days.get(day) || 0) + 1);
    for (const task of source.tasks) add(completionDay(task));
    for (const one of source.dones) add(studyDay(one.at, startHour));
    return days;
  }, [source.tasks, source.dones, startHour]);
  const done = [...finished].reduce(
    (sum, [day, count]) => sum + (day >= from && day <= to ? count : 0),
    0,
  );
  const kept = useMemo(
    () => keptPlans(source, from, to, minute, startHour),
    [source, from, to, minute, startHour],
  );
  const goalType = data.settings.dailyGoalType,
    goalDays = current.days.filter(
      (day) =>
        // Each day against the goal it had then.
        goalProgress(goalOn(data.settings, data.goalLog, day.day), {
          seconds: day.seconds,
          sessions: day.sessions,
          tasksCompleted: finished.get(day.day) || 0,
        })?.reached,
    );
  // Things worth knowing about the period, each of them something that was done.
  const board = useMemo(() => {
    const cells: [string, string, string][] = [];
    const best = [...current.days].sort((a, b) => b.seconds - a.seconds)[0];
    if (current.activeDays > 1)
      cells.push(['가장 많이 한 날', span(best.seconds), dayName(best.day)]);
    const longest = [...view.parts].sort((a, b) => b.end - b.start - (a.end - a.start))[0];
    if (longest)
      cells.push([
        '가장 길게 이어서',
        span((longest.end - longest.start) / 1000),
        taskIn(source, longest.session.taskId)?.title || '지운 업무',
      ]);
    if (goalType !== 'none')
      cells.push([
        '목표를 채운 날',
        `${goalDays.length}일`,
        `하루 ${goalType === 'time' ? span(data.settings.dailyGoalTarget * 60) : `${data.settings.dailyGoalTarget}${goalType === 'sessions' ? '세션' : '개'}`}`,
      ]);
    // A habit takes a few days to be one.
    if (current.activeDays >= 3) {
      const begins = new Map<string, number>();
      for (const session of source.sessions) {
        const day = studyDay(session.startedAt, startHour);
        if (day >= from && day <= to)
          begins.set(day, Math.min(begins.get(day) ?? Infinity, session.startedAt));
      }
      const hours = [...begins.values()].map((time) => new Date(time).getHours()),
        count = (hour: number) => hours.filter((h) => h === hour).length,
        usual = [...new Set(hours)].sort((a, b) => count(b) - count(a) || a - b)[0];
      if (usual !== undefined && count(usual) > 1)
        cells.push([
          '하루를 여는 때',
          `${usual < 12 ? '오전' : '오후'} ${usual % 12 || 12}시`,
          `${hours.length}일 가운데 ${count(usual)}일`,
        ]);
    }
    if (range > 7 && current.activeDays >= 7) {
      const weekday = current.byWeekday.indexOf(Math.max(...current.byWeekday));
      cells.push([
        '가장 많이 한 요일',
        `${WEEKDAYS[weekday]}요일`,
        `모두 ${span(current.byWeekday[weekday])}`,
      ]);
    }
    cells.push([
      '기록한 날',
      `${current.activeDays}일`,
      !back && view.streakDays > 1
        ? `${view.streakDays}일째 이어 가는 중`
        : `하루 평균 ${span(total / Math.max(1, current.activeDays))}`,
    ]);
    cells.push([
      '세션',
      `${current.sessionCount}개`,
      `평균 ${span(current.averageSessionSeconds)}`,
    ]);
    if (done)
      cells.push([
        '끝낸 업무',
        `${done}개`,
        range === 7 ? '7일 동안' : `${range === 84 ? '12주' : '30일'} 동안`,
      ]);
    return cells.slice(0, 6);
  }, [view, done, goalDays.length, data.settings]);
  const picked = pointed && current.days.find((day) => day.day === pointed);
  const save = async (name: string, content: string) => {
    try {
      const result = await api.command<{ path: string } | null>('export:save', { name, content });
      if (result) onToast('파일을 저장했어요.');
    } catch (error) {
      onError(errors(error));
    }
  };
  /** Nothing has ever been recorded. */
  const none = !source.sessions.length;
  const period = back
    ? `${shortName(from)} – ${shortName(to)}`
    : `지난 ${range === 84 ? '12주' : `${range}일`}`;
  return (
    <div className="stats-view">
      <ViewHead
        title="통계"
        tools={
          <>
            {tools}
            <button className="report-open" onClick={openReport}>
              <FileText className="tool-icon" />
              주간보고 초안
            </button>
          </>
        }
      >
        {spaces.length > 1 && <SpacePicker spaces={spaces} chosen={chosen} onChange={choose} />}
        <div className="day-move">
          <button
            aria-label="이전 기간"
            title="이전 기간"
            disabled={from <= first}
            onClick={() => setBack(back + 1)}
          >
            <svg viewBox="0 0 8 14" aria-hidden="true">
              <path d="M7 1L1 7l6 6" />
            </svg>
          </button>
          <button
            aria-label="다음 기간"
            title="다음 기간"
            disabled={!back}
            onClick={() => setBack(back - 1)}
          >
            <svg viewBox="0 0 8 14" aria-hidden="true">
              <path d="M1 1l6 6-6 6" />
            </svg>
          </button>
        </div>
        <div className="segmented" role="group" aria-label="통계 기간">
          {RANGES.map((item) => (
            <button
              key={item.days}
              aria-pressed={range === item.days}
              onClick={() => {
                setRange(item.days);
                setBack(0);
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      </ViewHead>
      <section className="stats-lead" aria-label="기간 요약">
        <div>
          <p>{period}</p>
          <strong className="num">
            {total >= 60
              ? span(total)
              : total
                ? '1분 미만'
                : none
                  ? '첫 기록을 기다려요'
                  : '기록 없음'}
          </strong>
          <p>
            {total < 60 ? (
              none ? (
                '타이머를 쓰거나 기록을 추가하면 아래 선 위에 그려져요.'
              ) : total ? (
                '조금이라도 했으면 남아요'
              ) : (
                '쉬어 간 기간이에요'
              )
            ) : !compared || before[before.length - 1] < 60 ? (
              current.activeDays > 1 ? (
                `${current.activeDays}일에 나눠 했어요`
              ) : (
                `${dayName(current.days.find((day) => day.seconds > 0)!.day)} 하루에 했어요`
              )
            ) : Math.abs(difference) < 60 ? (
              '그 앞 기간과 거의 같아요'
            ) : (
              <>
                {/* Seven days before these are last week, unless it is a week gone by. */}
                {range === 7 && !back ? '지난주' : `그 앞 ${range === 84 ? '12주' : `${range}일`}`}
                {back ? '' : ' 이맘때'}보다{' '}
                <b>
                  {span(Math.abs(difference))} {difference > 0 ? '더' : '덜'}
                </b>{' '}
                했어요
              </>
            )}
          </p>
        </div>
        {total >= 60 && current.activeDays > 1 && (
          <div className="stats-climb">
            <Rise now={soFar.slice(skipped)} before={compared ? before.slice(skipped) : []} />
            {compared && (
              <p aria-hidden="true">
                <i />
                {back ? '이 기간' : period}
                <i className="then" />그 앞 {RANGES.find((r) => r.days === range)?.label}
              </p>
            )}
          </div>
        )}
      </section>
      <section aria-label="하루하루" ref={lines}>
        <h2>
          하루하루
          <small className="num" aria-live="polite">
            {picked
              ? `${dayName(picked.day)} · ${picked.seconds ? span(picked.seconds) : '기록 없음'}`
              : '선 하나가 하루예요'}
          </small>
        </h2>
        <DayLines
          days={current.days.slice(skipped)}
          parts={view.parts.map((part) => {
            const task = taskIn(source, part.session.taskId);
            return {
              ...part,
              project: task?.projectId || '',
              color: projectIn(source, task)?.color || '#9aaaac',
              title: task?.title || '지운 업무',
            };
          })}
          startHour={startHour}
          today={today}
          met={new Set(goalDays.map((day) => day.day))}
          lit={lit}
          onPoint={setPointed}
          onOpen={openDay}
        />
      </section>
      {total > 0 && (
        <>
          <section
            className="stats-shares"
            aria-label={by === 'project' ? '프로젝트별' : by === 'task' ? '업무별' : '태그별'}
          >
            <h2>무엇에 썼나</h2>
            <div className="segmented" role="group" aria-label="나누는 기준">
              {(
                [
                  ['project', '프로젝트'],
                  ['task', '업무'],
                  ['tag', '태그'],
                ] as const
              ).map(([id, label]) => (
                <button key={id} aria-pressed={by === id} onClick={() => setBy(id)}>
                  {label}
                </button>
              ))}
            </div>
            <div className="stats-tank">
              <Layers
                height={220}
                size={3.4}
                share={1.03}
                lit={lit}
                layers={current.byProject.map((item) => ({
                  id: item.id,
                  color: item.color,
                  seconds: item.seconds,
                }))}
              />
            </div>
            <div className="stats-rows">
              {shownRows.map((item) => (
                <div
                  className={`stats-row pc${item.unnamed ? ' unnamed' : ''}`}
                  style={item.color ? pc(item.color) : undefined}
                  key={item.id}
                  onPointerEnter={() => setLit(item.project || undefined)}
                  onPointerLeave={() => setLit(undefined)}
                >
                  <i className={by === 'tag' ? 'none' : ''} />
                  <span>
                    {item.name}
                    {item.small && <small>{item.small}</small>}
                  </span>
                  <b className="num">{item.seconds < 60 ? '1분 미만' : span(item.seconds)}</b>
                  <em className="num">{Math.round((item.seconds / total) * 100)}%</em>
                </div>
              ))}
              {rows.length > shownRows.length && (
                <p className="stats-rest">그 밖에 {rows.length - shownRows.length}개</p>
              )}
              {by === 'tag' && !rows.length && (
                <p className="quiet-empty">태그가 달린 기록이 없어요.</p>
              )}
            </div>
          </section>
          {kept.planned >= 60 && (
            <section className="stats-kept" aria-label="계획과 실제">
              <h2>
                계획과 실제
                <small className="num">
                  계획한 {span(kept.planned)} 가운데 <b>{span(kept.done)}</b> 했어요
                  {kept.other >= 60 && ` · 계획 없이 한 ${span(kept.other)}`}
                </small>
              </h2>
              {kept.byProject.slice(0, 6).map(({ id, planned, done: spent }) => {
                const project = projectOf(id),
                  most = Math.max(...kept.byProject.map((one) => Math.max(one.planned, one.done)));
                return (
                  <div
                    key={id}
                    className="kept-row pc"
                    style={
                      {
                        ...(project ? pc(project.color) : {}),
                        '--plan': planned / most,
                        '--did': spent / most,
                      } as CSSProperties
                    }
                  >
                    <span>{projectTitle(project)}</span>
                    <div aria-hidden="true">
                      <i />
                      {spent >= 60 && <u />}
                    </div>
                    <p className="num">
                      <b>{spent < 60 ? '0분' : span(spent)}</b> / {span(planned)}
                    </p>
                  </div>
                );
              })}
            </section>
          )}
          <section className="stats-board" aria-label="숫자로 보기">
            {board.map(([label, value, note]) => (
              <div key={label}>
                <span>{label}</span>
                <strong className="num">{value}</strong>
                <small>{note}</small>
              </div>
            ))}
          </section>
        </>
      )}
      {!none && (
        <section className="stats-export" aria-label="내보내기">
          <h2>
            내보내기 <small>스프레드시트 · 스크립트 · AI용</small>
          </h2>
          <p>
            이 화면은 사람이 보는 통계예요. 아래 파일은 다른 프로그램이나 AI가 읽기 좋게 만든
            기록이에요.
          </p>
          <div className="stats-export-buttons">
            <button
              className="secondary"
              onClick={() =>
                void save(`${__APP_FILE__}-sessions-${today}.csv`, sessionsCsv(scope, startHour))
              }
            >
              세션 CSV
            </button>
            <button
              className="secondary"
              onClick={() =>
                void save(
                  `${__APP_FILE__}-summary-${today}.json`,
                  JSON.stringify(aiSummary(scope, data.settings, now), null, 2) + '\n',
                )
              }
            >
              AI용 JSON
            </button>
            <button
              className="secondary"
              onClick={() => {
                void api
                  .command('export:copy', { text: aiMarkdown(scope, data.settings, now) })
                  .then(
                    () => onToast('AI용 요약을 복사했어요.'),
                    (error) => onError(errors(error)),
                  );
              }}
            >
              AI용 요약 복사
            </button>
          </div>
          <div className="stats-auto">
            <span>
              자동 내보내기
              <small>
                {data.settings.autoExportDir ||
                  '폴더를 정하면 기록이 바뀔 때마다 파일을 다시 써요.'}
              </small>
            </span>
            {data.settings.autoExportDir ? (
              <button
                className="text-button"
                onClick={() =>
                  void api
                    .command('settings:update', { autoExportDir: '' })
                    .catch((error) => onError(errors(error)))
                }
              >
                해제
              </button>
            ) : (
              <button
                className="text-button"
                onClick={() =>
                  void api.command('export:pickDir').catch((error) => onError(errors(error)))
                }
              >
                폴더 선택
              </button>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

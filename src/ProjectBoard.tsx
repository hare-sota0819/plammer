import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { Check, MoreHorizontal, Pencil, X } from 'lucide-react';
import type { Preferences, Project, Task, Trashed } from './types';
import type { Ctx } from './ctx';
import type { MenuEntry } from './ContextMenu';
import Empty from './Empty';
import { arrangeProjects, arrangeTasks } from './order';
import { overlayOpen } from './overlay';
import { usePhone } from './phone';
import { isMac } from './platform';
import { PriorityBadge } from './StudyPanels';
import { archiveTasks, changeTasks, deleteTasks, taskChanges } from './task-menu';
import { repeatText } from '../electron/repeat.mjs';
import { IconButton } from './ui';
import { amountText, dayKey, duration, periodText, sortTasks, span } from './utils';
import './board.css';

/** 모든 업무, or what has been put away: the tasks under their projects. */
export default function ProjectBoard({
  ctx,
  search,
  newTask,
  archived,
  sort,
  matching,
  picking,
  setPicking,
  onMenu,
  onProjectMenu,
}: {
  ctx: Ctx;
  /** What is being looked for, to say so when it is not here. */
  search: string;
  newTask: (title?: string) => void;
  archived: boolean;
  sort: Preferences['taskSort'];
  matching: (t: Task) => boolean;
  /** Several are being chosen: a press on a line chooses it instead of opening it. */
  picking: boolean;
  setPicking: (on: boolean) => void;
  /** The right-click menu of a task that is not put away. */
  onMenu: (event: MouseEvent, p: Project, t: Task) => void;
  onProjectMenu: (event: MouseEvent, p: Project) => void;
}) {
  const { data } = ctx,
    phone = usePhone();
  // Amount and review count are study habits; work mode leaves them out.
  const study = data.settings.useMode !== 'work';
  // '목록 순서' follows the project list: its order of projects, and of the tasks inside each.
  const projects = archived
    ? data.projects
    : arrangeProjects(data.projects, data.settings.projectSort);
  const groups = projects
    .map((project) => {
      const tasks = data.tasks.filter(
        (t) =>
          t.projectId === project.id &&
          (archived ? project.archived || t.archived : !project.archived && !t.archived) &&
          matching(t),
      );
      return {
        project,
        tasks:
          sort === 'recent' && !archived
            ? arrangeTasks(tasks, data.settings.listSort)
            : sortTasks(tasks, sort),
      };
    })
    .filter(({ project, tasks }) => tasks.length > 0 || (archived && project.archived));

  // ---- Several at once ----
  const [picked, setPicked] = useState<Set<string>>(new Set()),
    // Where a stretch chosen with Shift begins.
    from = useRef(''),
    order = groups.flatMap(({ project, tasks }) =>
      archived && project.archived ? [] : tasks.map((task) => task.id),
    ),
    chosen = order
      .filter((id) => picked.has(id))
      .map((id) => data.tasks.find((task) => task.id === id)!),
    choosing = picking || chosen.length > 0;
  const done = () => {
    setPicked(new Set());
    setPicking(false);
  };
  const pick = (id: string, stretch: boolean) => {
    const next = new Set(picked),
      start = order.indexOf(from.current),
      end = order.indexOf(id);
    if (stretch && start >= 0)
      for (const one of order.slice(Math.min(start, end), Math.max(start, end) + 1)) next.add(one);
    else if (!next.delete(id)) next.add(id);
    from.current = id;
    setPicked(next);
  };
  const latest = useRef<(event: KeyboardEvent) => void>(() => {});
  latest.current = (event) => {
    const typing = (event.target as Element).matches?.('input, textarea, select');
    if (typing || overlayOpen() || document.querySelector('.modal')) return;
    const mod = isMac ? event.metaKey : event.ctrlKey;
    if (event.key === 'Escape' && choosing) done();
    else if (mod && !event.shiftKey && event.code === 'KeyA' && order.length)
      setPicked(new Set(order));
    else if ((event.key === 'Delete' || event.key === 'Backspace') && chosen.length) {
      deleteTasks(ctx, chosen);
      done();
    } else return;
    event.preventDefault();
  };
  useEffect(() => {
    const key = (event: KeyboardEvent) => latest.current(event);
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);
  const several = (entry: MenuEntry) => (event: MouseEvent) => {
    if (!entry || !('more' in entry) || !entry.more) return;
    // Over the button that asked for it, since the bar lies along the bottom.
    const at = event.currentTarget.getBoundingClientRect();
    ctx.menu(
      { ...event, clientX: at.left, clientY: at.top - 6, preventDefault() {} } as MouseEvent,
      entry.label,
      entry.more.map((one) =>
        one && 'onSelect' in one && one.onSelect
          ? {
              ...one,
              onSelect: () => {
                one.onSelect!();
                done();
              },
            }
          : one,
      ),
    );
  };
  const changes = chosen.length ? taskChanges(ctx, chosen) : null,
    left = chosen.filter((task) => !task.completed);
  const act = (go: () => void) => () => {
    go();
    done();
  };

  const words = search.trim().toLowerCase(),
    trash = archived
      ? data.trash.filter((item) => !words || item.title.toLowerCase().includes(words))
      : [];
  const awayMenu = (event: MouseEvent, task: Task) =>
    ctx.menu(event, task.title, [
      {
        label: '복원',
        onSelect: () =>
          void changeTasks(ctx, [task], { archived: false }, '업무를 목록으로 되돌렸어요.'),
      },
      null,
      { label: '업무 삭제', danger: true, onSelect: () => deleteTasks(ctx, [task]) },
    ]);
  return (
    <div className={`task-board${choosing ? ' choosing' : ''}`}>
      {groups.map(({ project: p, tasks }) => (
        <section
          key={p.id}
          className="pc"
          data-project={p.id}
          style={{ '--pc': p.color } as CSSProperties}
        >
          <header
            className={`board-head${p.isInbox ? ' inbox' : ''}`}
            onContextMenu={p.isInbox ? undefined : (event) => onProjectMenu(event, p)}
          >
            <i />
            <h2>{p.isInbox ? '미분류 업무' : p.name}</h2>
            {/* What is left of it, as the project list counts it. */}
            <span>
              {archived || tasks.some((task) => !task.completed)
                ? `${archived ? tasks.length : tasks.filter((task) => !task.completed).length}개`
                : '다 끝냄'}
            </span>
            {p.archived && <span className="archive-badge">보관됨</span>}
            {p.archived && (
              <button
                className="text-button"
                onClick={() => void ctx.run('project:archive', { id: p.id, archived: false })}
              >
                프로젝트 복원
              </button>
            )}
            {!p.isInbox && (
              <IconButton label={`${p.name} 메뉴`} onClick={(event) => onProjectMenu(event, p)}>
                <MoreHorizontal />
              </IconButton>
            )}
          </header>
          {tasks.map((t) => {
            const late = !archived && !t.completed && !!t.dueDate && t.dueDate < dayKey(new Date()),
              seconds = ctx.taskSeconds(t.id),
              fixed = archived && p.archived,
              on = picked.has(t.id);
            return (
              <div
                className={`task-card ${t.completed ? 'is-completed' : ''}${on ? ' picked' : ''}`}
                key={t.id}
                onContextMenu={
                  fixed
                    ? undefined
                    : (event) =>
                        archived
                          ? awayMenu(event, t)
                          : chosen.length > 1 && on
                            ? ctx.menu(event, `업무 ${chosen.length}개`, [
                                changes!.dueDate,
                                changes!.queueDays,
                                changes!.importance,
                                changes!.move,
                                null,
                                {
                                  label: '보관',
                                  onSelect: act(() => archiveTasks(ctx, chosen)),
                                },
                                {
                                  label: '삭제',
                                  danger: true,
                                  onSelect: act(() => deleteTasks(ctx, chosen)),
                                },
                              ])
                            : onMenu(event, p, t)
                }
              >
                {choosing && !fixed ? (
                  <button
                    className="task-pick"
                    role="checkbox"
                    aria-checked={on}
                    aria-label={`${t.title} 고르기`}
                    onClick={(event) => pick(t.id, event.shiftKey)}
                  >
                    {on && <Check strokeWidth={3} />}
                  </button>
                ) : (
                  <button
                    className="task-check"
                    disabled={archived}
                    aria-label={`${t.title} ${t.completed ? '완료 취소' : '완료'}`}
                    onClick={() => ctx.finish(t, !t.completed)}
                  >
                    {t.completed && (
                      <svg viewBox="0 0 26 26" aria-hidden="true">
                        <path d="M7.5 13.5l4 4 7.5-8.5" />
                      </svg>
                    )}
                  </button>
                )}
                <button
                  className="task-card-main"
                  disabled={archived && (fixed || !choosing)}
                  onClick={(event) => {
                    const more = isMac ? event.metaKey : event.ctrlKey;
                    if (choosing || more || event.shiftKey) pick(t.id, event.shiftKey);
                    else ctx.selectTask(t);
                  }}
                >
                  <strong>
                    <PriorityBadge task={t} />
                    {t.title}
                  </strong>
                  <span>
                    {t.tags.map((tag) => (
                      <small key={tag}>#{tag}</small>
                    ))}
                    {/* How far along: by steps when the task has them, otherwise by its amount. */}
                    {t.steps.length > 0 ? (
                      <small>
                        단계 {t.steps.filter((step) => step.done).length}/{t.steps.length}
                      </small>
                    ) : (
                      study && amountText(t) && <small>{amountText(t)}</small>
                    )}
                    {study && t.reviewCount > 0 && <small>{t.reviewCount}회독</small>}
                    {t.stuck && !t.completed && <small>막힘</small>}
                    {/* A task with a first day shows its whole period; otherwise its deadline. */}
                    {(t.startDate || t.dueDate) && (
                      <small className={`when${late ? ' overdue' : ''}`}>
                        {periodText(t)}
                        {t.dueTime && ` ${t.dueTime}`}
                      </small>
                    )}
                    {t.repeat && <Again task={t} />}
                    {t.needsDate && !t.completed && <small className="when">날짜 미정</small>}
                  </span>
                </button>
                <span className="task-card-duration">{seconds >= 1 && duration(seconds)}</span>
                {choosing ? null : archived ? (
                  !p.archived && (
                    <button
                      className="text-button"
                      onClick={() =>
                        void changeTasks(
                          ctx,
                          [t],
                          { archived: false },
                          '업무를 목록으로 되돌렸어요.',
                        )
                      }
                    >
                      복원
                    </button>
                  )
                ) : (
                  <IconButton
                    label={`${t.title} 수정`}
                    onClick={() => ctx.open({ type: 'task', task: t })}
                  >
                    <Pencil />
                  </IconButton>
                )}
              </div>
            );
          })}
          {p.archived && tasks.length === 0 && (
            <p className="quiet-empty">보관된 프로젝트예요. 복원하면 업무를 추가할 수 있어요.</p>
          )}
        </section>
      ))}
      {groups.length === 0 &&
        !trash.length &&
        (search.trim() ? (
          <Empty title={`‘${search.trim()}’ 업무는 여기에 없어요`}>
            업무 이름, 태그, 프로젝트 이름으로 찾아요.
          </Empty>
        ) : archived ? (
          <Empty title="아직 치워 둔 게 없어요" caps={['책', '회로', '밤식빵']}>
            다 쓴 프로젝트나 업무를 보관하면 여기로 와요. 쌓은 시간은 그대로 남아요.
          </Empty>
        ) : data.tasks.some((task) => !task.archived) ? (
          <Empty title="남은 일이 없어요" action="새 업무" onAction={() => newTask()}>
            다 끝내셨네요. 끝낸 업무는 ‘지난 완료 업무 포함’을 켜면 보여요.
          </Empty>
        ) : (
          <Empty
            title="머릿속에 있는 일부터 적어 볼까요?"
            first={study ? 'study' : 'work'}
            onFirst={newTask}
          >
            적어 두면 잠깐 잊고 있어도 돼요.
          </Empty>
        ))}
      {trash.length > 0 && <TrashList ctx={ctx} items={trash} />}
      {choosing && (
        <div className="pick-bar" role="toolbar" aria-label="고른 업무">
          <b className="num">{chosen.length ? `${chosen.length}개` : '업무를 골라 주세요'}</b>
          {changes && archived && (
            <>
              <button
                onClick={act(
                  () =>
                    void changeTasks(
                      ctx,
                      chosen,
                      { archived: false },
                      `업무 ${chosen.length}개를 목록으로 되돌렸어요.`,
                    ),
                )}
              >
                복원
              </button>
              <button className="danger" onClick={act(() => deleteTasks(ctx, chosen))}>
                삭제
              </button>
            </>
          )}
          {changes && !archived && (
            <>
              <button
                onClick={act(
                  () =>
                    void changeTasks(
                      ctx,
                      chosen,
                      { completed: !!left.length },
                      left.length
                        ? `업무 ${left.length}개를 끝냈어요.`
                        : `업무 ${chosen.length}개를 다시 할 일로 돌렸어요.`,
                    ),
                )}
              >
                {left.length ? '완료' : '완료 취소'}
              </button>
              <button aria-haspopup="menu" onClick={several(changes.dueDate)}>
                마감일
              </button>
              <button aria-haspopup="menu" onClick={several(changes.queueDays)}>
                큐
              </button>
              {!phone && (
                <button aria-haspopup="menu" onClick={several(changes.importance)}>
                  중요도
                </button>
              )}
              <button aria-haspopup="menu" onClick={several(changes.move)}>
                프로젝트
              </button>
              {!phone && <button onClick={act(() => archiveTasks(ctx, chosen))}>보관</button>}
              <button className="danger" onClick={act(() => deleteTasks(ctx, chosen))}>
                삭제
              </button>
            </>
          )}
          <button className="close" aria-label="고르기 끝내기" title="Esc" onClick={done}>
            <X />
          </button>
        </div>
      )}
    </div>
  );
}

/** Two arrows going round, and how often. */
function Again({ task }: { task: Task }) {
  return (
    <small className="when again" title="끝내면 다음 차례로 넘어가요">
      <svg viewBox="0 0 12 12" aria-hidden="true">
        <path d="M2 5.2A4 4 0 0 1 9.6 4M10 6.8A4 4 0 0 1 2.4 8M9.9 1.8V4.2H7.5M2.1 10.2V7.8h2.4" />
      </svg>
      {shortRepeat(task)}
    </small>
  );
}
const shortRepeat = (task: Task) => repeatText(task.repeat!, task.dueDate);

const KINDS: Record<Trashed['kind'], string> = {
  project: '프로젝트',
  task: '업무',
  session: '집중 기록',
  event: '일정',
  goal: '목표',
  template: '구성',
};
const DAY = 86400000,
  KEEP = 30;
/** What was deleted, for as long as it can be had back. */
function TrashList({ ctx, items }: { ctx: Ctx; items: Trashed[] }) {
  const [sure, setSure] = useState(false),
    [all, setAll] = useState(false),
    shown = all ? items : items.slice(0, 8);
  const facts = ({ kind, detail }: Trashed) =>
    [
      KINDS[kind],
      kind === 'project' && !!detail.tasks && `업무 ${detail.tasks}개`,
      kind !== 'session' &&
        !!detail.seconds &&
        detail.seconds >= 60 &&
        `집중 ${span(detail.seconds)}`,
      kind === 'session' &&
        detail.startedAt &&
        `${new Date(detail.startedAt).getMonth() + 1}월 ${new Date(detail.startedAt).getDate()}일 ${span(detail.seconds || 0)}`,
    ]
      .filter(Boolean)
      .join(' · ');
  return (
    <section className="trash" aria-label="최근 삭제한 항목">
      <header className="board-head">
        <h2>최근 삭제한 항목</h2>
        <span>{items.length}개</span>
        {sure ? (
          <span className="trash-sure">
            모두 되살릴 수 없게 돼요.
            <button className="text-button" onClick={() => setSure(false)}>
              취소
            </button>
            <button
              className="text-button danger"
              onClick={() => {
                setSure(false);
                void ctx.run('trash:empty').then(() => ctx.toast('최근 삭제한 항목을 비웠어요.'));
              }}
            >
              비우기
            </button>
          </span>
        ) : (
          <button className="text-button" onClick={() => setSure(true)}>
            모두 비우기
          </button>
        )}
      </header>
      <p className="trash-note">삭제하고 30일 동안 여기에 남아 있어요.</p>
      <ul>
        {shown.map((item) => {
          const left = Math.max(1, Math.ceil((item.deletedAt + KEEP * DAY - ctx.now) / DAY));
          return (
            <li key={item.id}>
              <div>
                <b>{item.title || KINDS[item.kind]}</b>
                <small className="num">
                  {facts(item)} · {left}일 남음
                </small>
              </div>
              <button
                className="secondary"
                onClick={() =>
                  void ctx
                    .run<{ undo?: number }>('trash:restore', { id: item.id })
                    .then(
                      (result) =>
                        result &&
                        ctx.undoable(
                          `‘${item.title || KINDS[item.kind]}’ 되살렸어요.`,
                          result.undo,
                        ),
                    )
                }
              >
                되살리기
              </button>
              <IconButton
                label={`${item.title || KINDS[item.kind]} 완전히 삭제`}
                title="완전히 삭제"
                onClick={() => void ctx.run('trash:empty', { id: item.id })}
              >
                <X />
              </IconButton>
            </li>
          );
        })}
      </ul>
      {items.length > shown.length && (
        <button className="text-button trash-more" onClick={() => setAll(true)}>
          {items.length - shown.length}개 더 보기
        </button>
      )}
    </section>
  );
}

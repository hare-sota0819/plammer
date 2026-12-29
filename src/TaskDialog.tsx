import { useState, type FormEvent } from 'react';
import { CalendarArrowUp, CalendarDays, Clock, Flag, Folder, LoaderCircle } from 'lucide-react';
import type { Repeat, Snapshot, Task } from './types';
import DateInput from './DateInput';
import { ChoiceRow, DateRow, Select, TimeRow } from './PhoneField';
import RepeatField from './RepeatField';
import StepsEditor, { type StepDraft } from './StepsEditor';
import { PRIORITIES } from './StudyPanels';
import TimeField from './TimeField';
import { useDraft } from './draft';
import { usePhone } from './phone';
import { isMac } from './platform';
import { DraftNote, Modal, UNITS } from './ui';
import { errors, inboxId } from './utils';

export type TaskFields = {
  title: string;
  projectId: string;
  notes: string;
  tags: string[];
  dueDate: string;
  dueTime: string;
  startDate: string;
  repeat: Repeat | null;
  priority: number;
};
/** What is saved after the task itself: its amount, review count, stuck flag and steps. */
export type TaskProgress = {
  progressDone: number;
  progressTotal: number;
  progressUnit: string;
  reviewCount: number;
  stuck: boolean;
  /** The whole list as written. A step that keeps its id keeps its tick. */
  steps: { id?: string; title: string }[];
};
type TaskForm = {
  title: string;
  project: string;
  notes: string;
  tags: string;
  due: string;
  /** The time it is due, '' for any time of the day. */
  time: string;
  repeat: Repeat | null;
  start: string;
  priority: number;
  done: string;
  total: string;
  unit: string;
  review: number;
  stuck: boolean;
  steps: StepDraft[];
};
export default function TaskDialog({
  task,
  projectId,
  title = '',
  dueDate = '',
  data,
  close,
  notify,
  onSave,
  onArchive,
  onDelete,
  busy,
}: {
  task?: Task;
  projectId?: string;
  /** What a new one is called to begin with. */
  title?: string;
  /** When a new one is due to begin with. */
  dueDate?: string;
  data: Snapshot;
  close: () => void;
  notify: (message: string) => void;
  /** Resolves to whether the task was saved. */
  onSave: (fields: TaskFields, progress: TaskProgress) => Promise<boolean>;
  onArchive: () => Promise<void>;
  onDelete: () => void;
  busy: boolean;
}) {
  const study = data.settings.useMode !== 'work';
  const inbox = inboxId(data.projects);
  const draft = useDraft<TaskForm>(
    task ? `task:${task.id}` : `task:new${title && `:${title}`}${dueDate && `:${dueDate}`}`,
    {
      title: task?.title || title,
      project:
        task?.projectId ||
        projectId ||
        data.projects.find((p) => !p.archived && !p.isInbox)?.id ||
        inbox,
      notes: task?.notes || '',
      tags: task?.tags.join(', ') || '',
      due: task?.dueDate || dueDate,
      time: task?.dueTime || '',
      repeat: task?.repeat || null,
      start: task?.startDate || '',
      priority: task?.priority ?? 1,
      done: String(task?.progressDone || ''),
      total: String(task?.progressTotal || ''),
      unit: task?.progressUnit || '',
      review: task?.reviewCount || 0,
      stuck: task?.stuck || false,
      // Steps already saved keep their id; the ones typed here get one when the task is saved.
      steps: (task?.steps || []).map(({ id, title, done }) => ({ id, title, done })),
    },
  );
  const form = draft.value,
    set = draft.set;
  const [error, setError] = useState('');
  // A new task on a phone asks for its name, project, deadline and importance; the rest waits
  // behind one line until it is wanted, or is already there because something is in it.
  const phone = usePhone();
  const [more, setMore] = useState(
    () =>
      !!task ||
      !!(form.start || form.tags || form.notes || form.total || form.review || form.stuck) ||
      form.steps.length > 0,
  );
  const all = more || !phone;
  // Closing without saving keeps what was typed; the next time this window opens it is back.
  const leave = () => {
    if (draft.dirty) notify('쓰던 내용은 보관해 뒀어요. 다시 열면 이어서 쓸 수 있어요.');
    close();
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const amount = Math.min(100000, Number(form.total) || 0);
    const saved = await onSave(
      {
        title: form.title,
        projectId: form.project,
        notes: form.notes,
        tags: form.tags
          .split(',')
          .map((t) => t.trim().replace(/^#/, ''))
          .filter(Boolean),
        dueDate: form.due,
        dueTime: form.due ? form.time || '' : '',
        startDate: form.start,
        repeat: form.due ? form.repeat || null : null,
        priority: form.priority,
      },
      {
        progressTotal: amount,
        progressDone: Math.min(amount || 100000, Number(form.done) || 0),
        progressUnit: form.unit,
        reviewCount: form.review,
        stuck: form.stuck,
        steps: form.steps
          .filter((step) => step.title.trim())
          .map(({ id, title }) => ({ id, title: title.trim() })),
      },
    );
    if (saved) draft.clear();
  };
  const digits = (field: 'done' | 'total') => (e: { target: { value: string } }) =>
    set({ [field]: e.target.value.replace(/\D/g, '').slice(0, 6) });
  // With steps, how far along the task is reads from the steps; an amount would say it twice.
  const stepped = form.steps.some((step) => step.title.trim());
  const repeat = (
    <RepeatField
      value={form.repeat || null}
      day={form.due}
      onChange={(repeat) => set({ repeat })}
      line={(label, children, more) => (
        <div key={label || String(more)} className={`field${more ? ' repeat-line' : ''}`}>
          <span>{label}</span>
          {children}
        </div>
      )}
    />
  );
  return (
    <Modal title={task ? '업무 수정' : '새 업무'} size="form" onClose={leave}>
      <form onSubmit={(e) => void submit(e)}>
        {draft.restored && <DraftNote reset={draft.reset} />}
        <label className="field">
          <span>업무 이름</span>
          <input
            required
            maxLength={500}
            placeholder="무엇에 집중할까요?"
            value={form.title}
            onChange={(e) => set({ title: e.target.value })}
            autoFocus
          />
        </label>
        <div className={phone ? 'field-rows' : 'form-grid'}>
          <ChoiceRow
            label="프로젝트"
            title="프로젝트"
            icon={<Folder size={20} />}
            required
            // A draft begun before there was such a project names it by the word for it.
            value={form.project === 'inbox' ? inbox : form.project}
            onChange={(project) => set({ project })}
            options={[
              ...data.projects
                .filter((p) => !p.archived && !p.isInbox)
                .map((p) => ({ value: p.id, label: p.name, color: p.color })),
              {
                value: inbox,
                label: '미분류',
                color: data.projects.find((p) => p.id === inbox)?.color,
              },
            ]}
          />
          {phone ? (
            <>
              <DateRow
                label="마감일"
                title="마감일"
                icon={<CalendarDays size={20} />}
                empty={task?.needsDate ? '날짜를 정해 주세요' : '없음'}
                value={form.due}
                onChange={(due) => set({ due })}
              />
              {form.due && (
                <TimeRow
                  label="마감 시각"
                  title="마감 시각"
                  icon={<Clock size={20} />}
                  value={form.time || ''}
                  onChange={(time) => set({ time })}
                />
              )}
              {form.due && repeat}
            </>
          ) : (
            <div className="field">
              <span>
                마감일{' '}
                <small>{task?.needsDate ? '불러온 업무예요 · 날짜를 정해 주세요' : '선택'}</small>
              </span>
              <div className="day-time">
                <DateInput
                  label="마감일"
                  empty={task?.needsDate ? '날짜를 정해 주세요' : '없음'}
                  value={form.due}
                  onChange={(due) => set({ due })}
                />
                <TimeField
                  label="마감 시각"
                  empty="시각"
                  disabled={!form.due}
                  value={form.due ? form.time || '' : ''}
                  onChange={(time) => set({ time })}
                />
              </div>
            </div>
          )}
          <div className="field">
            <span>
              {phone && (
                <i className="field-row-icon" aria-hidden="true">
                  <Flag size={20} />
                </i>
              )}
              중요도
            </span>
            <div className="segmented" role="group" aria-label="중요도">
              {PRIORITIES.map((item) => (
                <button
                  type="button"
                  key={item.value}
                  aria-pressed={form.priority === item.value}
                  onClick={() => set({ priority: item.value })}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
          {/* A task that runs over several days also has a first day. */}
          {all && (
            <DateRow
              label="시작일"
              hint="선택"
              title="시작일"
              icon={<CalendarArrowUp size={20} />}
              value={form.start}
              onChange={(start) => set({ start })}
            />
          )}
          {!phone && form.due && repeat}
        </div>
        {!all && (
          <button type="button" className="form-more" onClick={() => setMore(true)}>
            시작일, 태그, {study ? '분량, ' : ''}단계, 메모 정하기
          </button>
        )}
        {all && (
          <label className="field">
            <span>
              태그 <small>쉼표로 구분</small>
            </span>
            <input
              value={form.tags}
              maxLength={500}
              onChange={(e) => set({ tags: e.target.value })}
              placeholder="과제, 코딩, 읽기"
            />
          </label>
        )}
        {all && study && (
          <div className="form-grid amount-row">
            <div className="field">
              <span>
                분량 <small>선택 · 문제나 쪽처럼 셀 수 있을 때</small>
              </span>
              {stepped ? (
                <p className="field-note">단계가 있어서 단계 진행으로 보여 줘요.</p>
              ) : (
                <div className="inline-fields">
                  <input
                    aria-label="끝낸 분량"
                    inputMode="numeric"
                    value={form.done}
                    placeholder="0"
                    disabled={!form.total}
                    onChange={digits('done')}
                  />
                  <span>/</span>
                  <input
                    aria-label="전체 분량"
                    inputMode="numeric"
                    value={form.total}
                    placeholder="전체"
                    onChange={digits('total')}
                  />
                  <Select
                    name="분량 단위"
                    value={form.unit}
                    onChange={(unit) => set({ unit })}
                    options={[
                      { value: '', label: '단위' },
                      ...[...new Set([...UNITS, form.unit])]
                        .filter(Boolean)
                        .map((unit) => ({ value: unit, label: unit })),
                    ]}
                  />
                </div>
              )}
            </div>
            <div className="field">
              <span>회독 · 막힘</span>
              <div className="inline-fields">
                <button
                  type="button"
                  className="secondary square"
                  aria-label="회독 하나 줄이기"
                  disabled={form.review <= 0}
                  onClick={() => set({ review: form.review - 1 })}
                >
                  −
                </button>
                <b>{form.review}회독</b>
                <button
                  type="button"
                  className="secondary square"
                  aria-label="회독 하나 늘리기"
                  disabled={form.review >= 1000}
                  onClick={() => set({ review: form.review + 1 })}
                >
                  +
                </button>
                <label className="completed-visibility">
                  <input
                    type="checkbox"
                    checked={form.stuck}
                    onChange={(e) => set({ stuck: e.target.checked })}
                  />
                  막힌 업무로 표시
                </label>
              </div>
            </div>
          </div>
        )}
        {all && (
          <div className="field">
            <span>단계 나누기 {!phone && <small>Enter 다음 단계 · Shift+Enter 줄바꿈</small>}</span>
            <StepsEditor steps={form.steps} onChange={(steps) => set({ steps })} />
          </div>
        )}
        {all && (
          <label className="field">
            <span>메모</span>
            <textarea
              rows={3}
              maxLength={20000}
              value={form.notes}
              onChange={(e) => set({ notes: e.target.value })}
              placeholder="다음에 할 일, 기억해 둘 내용을 적어 주세요."
            />
          </label>
        )}
        {isMac && (
          <p className="form-hint">
            {task?.reminderId
              ? '제목·메모·마감일·완료 상태는 연결된 미리알림에 반영돼요.'
              : data.settings.appleEnabled && data.settings.reminderListId && !task
                ? '선택한 미리알림 목록에 [생성일–마감일] [프로젝트명] 업무명으로 생성돼요.'
                : 'Mac에 저장돼요. 새 업무는 미리알림 연동을 켜면 선택한 목록에도 생성돼요.'}{' '}
            프로젝트와 태그는 이 앱에서 관리해요.
          </p>
        )}
        {error && <p className="field-error">{error}</p>}
        <div className="modal-actions">
          {task && (
            <button type="button" className="danger-link" disabled={busy} onClick={onDelete}>
              삭제
            </button>
          )}
          {task && !task.archived && (
            <button
              type="button"
              className="muted-button"
              onClick={() => {
                void onArchive().catch((e) => setError(errors(e)));
              }}
            >
              보관
            </button>
          )}
          <button type="button" className="secondary" onClick={leave}>
            취소
          </button>
          <button className="primary" disabled={busy || !form.title.trim()}>
            {busy ? <LoaderCircle className="spin" size={15} /> : null}저장
          </button>
        </div>
      </form>
    </Modal>
  );
}

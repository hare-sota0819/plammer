import { useState } from 'react';
import { ChevronLeft, Flag, Pin, Plus, Target } from 'lucide-react';
import type { Goal } from './types';
import type { Ctx } from './ctx';
import { DateRow } from './PhoneField';
import { useDraft } from './draft';
import { usePhone } from './phone';
import { DraftNote, Modal } from './ui';
import { dayKey, errors, goalCountdown, goalPeriod } from './utils';

type Saved = { undo?: number };
/**
 * The days that are counted down to. With one or more there they are listed, the nearest first,
 * and one of them can be kept at the top; with none the window begins with a new one.
 */
export default function GoalDialog({
  ctx,
  goal,
  fresh,
  close,
}: {
  ctx: Ctx;
  /** The one to change; the list when it is left out. */
  goal?: Goal;
  fresh?: boolean;
  close: () => void;
}) {
  const { goals } = ctx.data;
  const [open, setOpen] = useState<Goal | 'new' | null>(
      goal || (fresh || !goals.length ? 'new' : null),
    ),
    // Opened from the list, a goal leads back to it.
    listed = !goal && !fresh && goals.length > 0;
  const today = dayKey(new Date(ctx.now)),
    end = (one: Goal) => one.endDate || one.date,
    ahead = goals.filter((one) => end(one) >= today),
    gone = goals.filter((one) => end(one) < today).reverse(),
    top = goals.find((one) => one.pinned) || ahead[0] || gone[0];
  if (open)
    return (
      <GoalForm
        key={open === 'new' ? 'new' : open.id}
        ctx={ctx}
        goal={open === 'new' ? undefined : open}
        back={listed ? () => setOpen(null) : undefined}
        close={close}
      />
    );
  const row = (one: Goal) => (
    <li key={one.id} className={one === top ? 'top' : ''}>
      <button type="button" className="goal-open" onClick={() => setOpen(one)}>
        <b className="goal-count num">{goalCountdown(one.date, today, one.endDate)}</b>
        <span>
          <strong>{one.name}</strong>
          <small className="num">{goalPeriod(one.date, one.endDate)}</small>
        </span>
      </button>
      <button
        type="button"
        className="goal-pin"
        aria-pressed={one.pinned}
        aria-label={`${one.name} 맨 위에 두기`}
        title={one.pinned ? '맨 위에 두지 않기' : '맨 위에 두기'}
        onClick={() =>
          void ctx.run('goal:save', {
            id: one.id,
            name: one.name,
            date: one.date,
            endDate: one.endDate,
            pinned: !one.pinned,
          })
        }
      >
        <Pin />
      </button>
    </li>
  );
  return (
    <Modal title="목표" onClose={close}>
      <ul className="goal-list">{ahead.map(row)}</ul>
      {gone.length > 0 && (
        <>
          <h3 className="goal-gone">지난 목표</h3>
          <ul className="goal-list gone">{gone.map(row)}</ul>
        </>
      )}
      <button type="button" className="goal-new" onClick={() => setOpen('new')}>
        <Plus />새 목표
      </button>
    </Modal>
  );
}

function GoalForm({
  ctx,
  goal,
  back,
  close,
}: {
  ctx: Ctx;
  goal?: Goal;
  back?: () => void;
  close: () => void;
}) {
  const phone = usePhone();
  const draft = useDraft(goal ? `goal:${goal.id}` : 'goal', {
    name: goal?.name || '',
    date: goal?.date || '',
    end: goal?.endDate || '',
  });
  const { name, date, end } = draft.value;
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const leave = () => {
    if (draft.dirty) ctx.toast('쓰던 내용은 보관해 뒀어요. 다시 열면 이어서 쓸 수 있어요.');
    close();
  };
  const act = async (command: string, payload: object, said: string) => {
    setBusy(true);
    try {
      const result = await window.focusdesk.command<Saved>(command, payload);
      draft.clear();
      (back || close)();
      ctx.undoable(said, result?.undo);
    } catch (problem) {
      setError(errors(problem));
      setBusy(false);
    }
  };
  return (
    <Modal title={goal ? '목표 수정' : '새 목표'} onClose={leave}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void act(
            'goal:save',
            { id: goal?.id, name, date, endDate: end },
            goal ? '목표를 바꿨어요.' : '목표를 추가했어요.',
          );
        }}
      >
        {back && (
          <button type="button" className="goal-back" onClick={back}>
            <ChevronLeft />
            목표 전체
          </button>
        )}
        {draft.restored && <DraftNote reset={draft.reset} />}
        <label className="field">
          <span>목표명</span>
          <input
            autoFocus
            required
            maxLength={60}
            placeholder="예: 이번 달 책 한 권 읽기"
            value={name}
            onChange={(event) => draft.set({ name: event.target.value })}
          />
        </label>
        <div className={phone ? 'field-rows' : 'form-grid'}>
          <DateRow
            label="목표 날짜"
            title="목표 날짜"
            icon={<Target size={20} />}
            required
            empty="날짜 고르기"
            value={date}
            onChange={(date) => draft.set({ date })}
          />
          {/* A goal that runs over several days also has a last day. */}
          <DateRow
            label="끝나는 날"
            hint="선택 · 며칠에 걸친 목표일 때"
            title="끝나는 날"
            icon={<Flag size={20} />}
            min={date || undefined}
            value={end}
            onChange={(end) => draft.set({ end })}
          />
        </div>
        {name.trim() && date && (
          <div className="goal-preview">
            <strong>{name.trim()}</strong>
            <b>{goalCountdown(date, dayKey(new Date()), end)}</b>
          </div>
        )}
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        <div className="modal-actions">
          {goal && (
            <button
              type="button"
              className="danger-link"
              disabled={busy}
              onClick={() => void act('goal:delete', { id: goal.id }, '목표를 삭제했어요.')}
            >
              삭제
            </button>
          )}
          <button type="button" className="secondary" onClick={back || leave}>
            취소
          </button>
          <button className="primary" disabled={busy || !name.trim() || !date}>
            저장
          </button>
        </div>
      </form>
    </Modal>
  );
}

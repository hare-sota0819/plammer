import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { MakeUp } from './share-link';
import { encodeMakeUp, linkOf, LONG, MOST, readLink } from './share-link';
import { choose, forget, started, useReceived, type Want } from './received';
import type { DialogState, Snapshot } from './types';
import type { Way } from './ctx';
import { Picture, projectPicture } from './pictures';
import { usePhone } from './phone';
import { errors } from './utils';
import { Modal } from './ui';
import './onboarding.css';
import './make-up.css';

const api = window.focusdesk;
const copy = (link: string) => api.command('export:copy', { text: link });
/** What its colour is until it has one: a new project is given its own as it is added. */
const PLAIN = '#8d8d8b';

const counts = (made: MakeUp) => {
  const steps = made.tasks.reduce((sum, task) => sum + task.steps.length, 0);
  return `업무 ${made.tasks.length}개${steps ? ` · 단계 ${steps}개` : ''}`;
};

/** The whole of a make-up, drawn as the project's own list will be: nothing in it goes unshown. */
function Contents({ made, notes, title }: { made: MakeUp; notes: boolean; title?: boolean }) {
  const picture = projectPicture(made);
  return (
    <div className="makeup pc" style={{ '--pc': made.color || PLAIN } as CSSProperties}>
      {title && (
        <div className="makeup-top">
          <b className="makeup-tile" aria-hidden="true">
            {picture ? <Picture name={picture} size={20} /> : [...made.name][0]}
          </b>
          <span>
            <strong>{made.name}</strong>
            <small>{counts(made)}</small>
          </span>
        </div>
      )}
      <ul>
        {made.tasks.map((task, index) => (
          <li key={index}>
            <i aria-hidden="true" />
            <div>
              <strong>
                {task.priority !== 1 && (
                  <i className={`priority ${task.priority === 2 ? 'must' : 'optional'}`}>
                    {task.priority === 2 ? '꼭' : '여유 되면'}
                  </i>
                )}
                {task.title}
              </strong>
              {(task.tags.length > 0 || task.progressTotal > 0 || task.steps.length > 0) && (
                <span>
                  {task.tags.map((tag) => (
                    <small key={tag}>#{tag}</small>
                  ))}
                  {task.progressTotal > 0 && (
                    <small>
                      {task.progressTotal}
                      {task.progressUnit}
                    </small>
                  )}
                  {task.steps.length > 0 && <small>단계 {task.steps.length}개</small>}
                </span>
              )}
              {task.steps.length > 0 && (
                <ol>
                  {task.steps.map((step, at) => (
                    <li key={at}>{step}</li>
                  ))}
                </ol>
              )}
              {notes && task.notes.trim() && <p>{task.notes.trim()}</p>}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
const datesToSet = (made: MakeUp) => {
  const dated = made.tasks.filter((task) => task.dated).length;
  return dated ? `날짜가 있던 업무 ${dated}개는 추가하면서 새 날짜를 정해요.` : '';
};

/** Shows what a link would carry, before there is one to send. */
function SendDialog({
  from,
  close,
  toast,
}: {
  from: { id?: string; projectId?: string };
  close: () => void;
  toast: (text: string) => void;
}) {
  const phone = usePhone(),
    canShare = phone && typeof navigator.share === 'function';
  const [made, setMade] = useState<MakeUp | null>(null),
    [name, setName] = useState(''),
    [notes, setNotes] = useState(false),
    [link, setLink] = useState(''),
    [error, setError] = useState('');
  useEffect(() => {
    api.command<MakeUp>('template:pack', from).then(
      (pack) => {
        setMade(pack);
        setName(pack.name);
      },
      (error) => setError(errors(error)),
    );
  }, []);
  const said = name.trim();
  useEffect(() => {
    setLink('');
    if (!made || !said) return;
    let late = false;
    encodeMakeUp({ ...made, name: said }, { notes }).then(
      (code) => {
        if (late) return;
        setError('');
        setLink(linkOf(code));
      },
      (error) => !late && setError(errors(error)),
    );
    return () => void (late = true);
  }, [made, said, notes]);
  const noted = made?.tasks.filter((task) => task.notes.trim()).length || 0,
    tooLong = link.length > MOST,
    ready = !!link && !tooLong;
  // The link is made already, so that copying and sharing begin in the press that asks for them.
  const copyIt = () =>
    copy(link).then(
      () => {
        close();
        toast('구성 링크를 복사했어요.');
      },
      (error) => setError(errors(error)),
    );
  const shareIt = () =>
    navigator.share({ title: `${said} · ${__APP_NAME__} 구성`, url: link }).then(
      close,
      // Closed without choosing anyone: it is still here to be sent.
      (error: Error) => error.name !== 'AbortError' && setError('공유 창을 열지 못했어요.'),
    );
  return (
    <Modal title="구성 링크 보내기" size="form" onClose={close}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (ready) void (canShare ? shareIt() : copyIt());
        }}
      >
        <label className="field">
          <span>구성 이름</span>
          <input
            required
            maxLength={60}
            value={name}
            disabled={!made}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        {made && (
          <>
            {noted > 0 && (
              <label className="setting-row study-toggle">
                <span>
                  메모 포함
                  <small>메모가 있는 업무 {noted}개</small>
                </span>
                <input
                  type="checkbox"
                  checked={notes}
                  onChange={(event) => setNotes(event.target.checked)}
                />
              </label>
            )}
          </>
        )}
        <p className="form-hint makeup-length" role="status">
          {error ? (
            <span className="field-error">{error}</span>
          ) : tooLong ? (
            <span className="field-error">
              링크가 {link.length.toLocaleString()}자라 보낼 수 없어요. {MOST.toLocaleString()}
              자까지 돼요.{notes ? ' 메모를 빼 보세요.' : ''}
            </span>
          ) : link.length > LONG ? (
            `링크가 ${link.length.toLocaleString()}자예요. 긴 링크는 메신저에 따라 잘릴 수 있어요.`
          ) : (
            `날짜, 완료 표시, 집중 기록은 담지 않아요.${link ? ` 링크 ${link.length.toLocaleString()}자` : ''}`
          )}
        </p>
        {made && (
          <>
            <div className="makeup-heading">
              <b>링크에 담기는 것</b>
              <span>{counts(made)}</span>
            </div>
            <Contents made={made} notes={notes} />
          </>
        )}
        <div className="modal-actions">
          {canShare ? (
            <button
              type="button"
              className="secondary"
              disabled={!ready}
              onClick={() => void copyIt()}
            >
              링크 복사
            </button>
          ) : (
            <button type="button" className="secondary" onClick={close}>
              취소
            </button>
          )}
          <button className="primary" disabled={!ready}>
            {canShare ? '공유' : '링크 복사'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** A make-up someone sent, over the app: what is in it, and what to do with it. */
function PreviewDialog({
  made,
  busy,
  link,
  take,
  close,
  toast,
}: {
  made: MakeUp;
  busy: boolean;
  /** Set where the link was opened, to be carried on to another device's app. */
  link?: string;
  take: (want: Want) => void;
  close: () => void;
  toast: (text: string) => void;
}) {
  return (
    <Modal title="받은 구성" size="form" onClose={close}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          take('project');
        }}
      >
        <Contents made={made} notes title />
        {datesToSet(made) && <p className="form-hint makeup-after">{datesToSet(made)}</p>}
        <div className="setting-row">
          <span>
            프로젝트로 만들지 않기
            <small>저장한 구성에 넣어 두고 필요할 때 골라 써요.</small>
          </span>
          <div className="setting-controls">
            <button
              type="button"
              className="text-button"
              disabled={busy}
              onClick={() => take('keep')}
            >
              구성으로만 저장
            </button>
          </div>
        </div>
        {link && <Elsewhere link={link} toast={toast} />}
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={close}>
            나중에
          </button>
          <button className="primary" disabled={busy}>
            내 {__APP_NAME__}에 추가
          </button>
        </div>
      </form>
    </Modal>
  );
}
/** The home screen's app and the browser keep their records apart; a link goes between them. */
function Elsewhere({ link, toast }: { link: string; toast?: (text: string) => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="setting-row">
      <span>
        다른 앱에 추가하기
        <small>홈 화면이나 PC의 앱에서 ‘링크로 받기’를 누르고 붙여 넣어요.</small>
      </span>
      <div className="setting-controls">
        <button
          type="button"
          className="text-button"
          onClick={() =>
            void copy(link).then(
              () => (toast ? toast('링크를 복사했어요.') : setCopied(true)),
              () => {},
            )
          }
        >
          {copied ? '복사했어요' : '링크 복사'}
        </button>
      </div>
    </div>
  );
}

/** A place to paste a link into, for the apps a tapped link does not open. */
function PasteDialog({ found, close }: { found: (made: MakeUp) => void; close: () => void }) {
  const [text, setText] = useState(''),
    [error, setError] = useState('');
  const field = useRef<HTMLInputElement>(null),
    phone = usePhone(),
    last = useRef('');
  const read = (value: string) => {
    last.current = value;
    setText(value);
    setError('');
    if (!value.trim()) return;
    readLink(value).then(
      ({ made }) => last.current === value && found(made),
      (error) => last.current === value && setError(errors(error)),
    );
  };
  const paste = async () => {
    field.current?.focus();
    try {
      const value = await navigator.clipboard.readText();
      if (value.trim()) read(value.trim());
      else setError('복사한 링크가 없어요.');
    } catch {
      // Not every browser lets a page look.
      setError(
        phone ? '칸을 길게 눌러 붙여 넣어 주세요.' : '칸을 누르고 Ctrl+V로 붙여 넣어 주세요.',
      );
    }
  };
  return (
    <Modal title="링크로 받기" onClose={close}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void paste();
        }}
      >
        <label className="field">
          <span>구성 링크</span>
          <input
            ref={field}
            autoComplete="off"
            spellCheck={false}
            placeholder="받은 링크를 붙여 넣어 주세요"
            value={text}
            onChange={(event) => read(event.target.value)}
          />
        </label>
        <p className="form-hint" role="status">
          {error ? (
            <span className="field-error">{error}</span>
          ) : (
            '무엇이 담겼는지 먼저 보여 드려요.'
          )}
        </p>
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={close}>
            취소
          </button>
          <button className="primary">붙여 넣기</button>
        </div>
      </form>
    </Modal>
  );
}

type Taken = {
  projectId?: string;
  name: string;
  added?: number;
  undated?: string[];
  undo?: number;
};
/** Everything about make-ups that go from one person to another, over the open app. */
export function MakeUps({
  data,
  dialog,
  setDialog,
  toast,
  undoable,
  onError,
  show,
}: {
  data: Snapshot;
  dialog: DialogState;
  setDialog: (dialog: DialogState) => void;
  toast: (text: string, way?: Way) => void;
  undoable: (message: string, ...steps: (number | undefined)[]) => void;
  onError: (message: string) => void;
  /** Goes to a project that has just been added. */
  show: (projectId: string) => void;
}) {
  const received = useReceived(),
    [pasted, setPasted] = useState<MakeUp | null>(null),
    [busy, setBusy] = useState(false),
    taking = useRef(false);
  useEffect(() => void started(true), []);
  useEffect(() => {
    if (dialog?.type !== 'receive') setPasted(null);
  }, [dialog]);
  async function take(made: MakeUp, want: Want, done: () => void) {
    if (taking.current) return;
    taking.current = true;
    setBusy(true);
    try {
      const taken = await api.command<Taken>('template:take', {
        pack: made,
        keep: want === 'keep',
      });
      done();
      if (taken.projectId) {
        show(taken.projectId);
        undoable(`‘${taken.name}’ 프로젝트를 추가했어요. 업무 ${taken.added}개`, taken.undo);
        setDialog(taken.undated?.length ? { type: 'dates', taskIds: taken.undated } : null);
      } else {
        undoable(`‘${taken.name}’ 구성을 저장했어요.`, taken.undo);
        setDialog(null);
      }
    } catch (error) {
      onError(errors(error));
      // Asked again rather than tried again and again.
      if (received.want) choose(undefined);
    } finally {
      taking.current = false;
      setBusy(false);
    }
  }
  // Said yes to before the first run: now there is somewhere to put it.
  const waiting = received.state === 'ready' && received.want && !received.handed;
  useEffect(() => {
    if (waiting) void take(received.made!, received.want!, forget);
  }, [waiting]);

  if (dialog?.type === 'sendMakeUp')
    return <SendDialog from={dialog.from} close={() => setDialog(null)} toast={toast} />;
  if (dialog?.type === 'receive')
    return pasted ? (
      <PreviewDialog
        made={pasted}
        busy={busy}
        take={(want) => void take(pasted, want, () => {})}
        close={() => setDialog(null)}
        toast={toast}
      />
    ) : (
      <PasteDialog found={setPasted} close={() => setDialog(null)} />
    );
  // What came with the address waits for a window that is open to be done with.
  if (dialog || !data.onboarded) return null;
  if (received.state === 'problem')
    return (
      <Modal title="받은 구성" size="confirm" onClose={forget}>
        <p className="form-hint">{received.problem}</p>
        <div className="modal-actions">
          <button className="primary" onClick={forget}>
            닫기
          </button>
        </div>
      </Modal>
    );
  if (received.state !== 'ready' || waiting) return null;
  return (
    <PreviewDialog
      made={received.made!}
      link={linkOf(received.code!)}
      busy={busy}
      take={(want) => void take(received.made!, want, forget)}
      close={forget}
      toast={toast}
    />
  );
}

/** Whether what came with the address is to be shown in the app's place, before its records. */
export function useReceivedPage(data: Snapshot | null, error: string) {
  const { state, want, handed } = useReceived();
  if (state === 'none') return false;
  if (data) return !data.onboarded && !want && state !== 'gone';
  // In a tab without the records it stays; in one that is about to have them, only for someone
  // who has not been here before.
  return !!error || (!started() && !want && !handed);
}
/**
 * The first thing a person sees who was sent a make-up and has no app yet, or whose app is open
 * in another tab.
 */
export function ReceivedPage({ error }: { error: string }) {
  const { state, made, problem, want, handed, code } = useReceived(),
    phone = usePhone(),
    locked = !!error && 'locked' in document.documentElement.dataset;
  // Chosen here before it was known that another tab has the records: it is asked for there.
  useEffect(() => {
    if (locked && want && !handed) choose(want, true);
  }, [locked, want, handed]);
  const gone = state === 'gone',
    sent = gone || (locked && !!want);
  const page = (title: ReactNode, body: ReactNode, buttons: ReactNode) => (
    <div className="onboarding-shell asking step-received">
      <header className="welcome-titlebar">
        <span>{__APP_NAME__}</span>
      </header>
      <div className="welcome-form">
        <div className="welcome-top">
          <b className="welcome-mark">{__APP_NAME__}</b>
        </div>
        <main className="welcome-content" key={`${state}${sent}`}>
          <section className="welcome-fields">
            <h1 tabIndex={-1}>{title}</h1>
            {body}
          </section>
        </main>
        <footer className="welcome-footer">
          <div>{buttons}</div>
        </footer>
      </div>
    </div>
  );
  if (state === 'reading') return page('', null, null);
  if (state === 'problem')
    return page(
      <>
        <mark className="pt first">구성</mark>을
        <br />
        열지 못했어요
      </>,
      <p>{problem}</p>,
      <button className="primary" onClick={forget}>
        {error ? '닫기' : `${__APP_NAME__} 시작하기`}
      </button>,
    );
  if (sent)
    return page(
      <>
        열려 있는 <mark className="pt">탭</mark>에서
        <br />
        이어 주세요
      </>,
      <p>
        {gone
          ? '이 탭은 이제 닫아도 돼요.'
          : `${__APP_NAME__}가 다른 탭에 열려 있어요. 그 탭에 ‘${made?.name}’ 구성을 띄워 뒀어요.`}
      </p>,
      gone ? null : (
        <button className="secondary" onClick={() => location.reload()}>
          그 탭을 닫았어요
        </button>
      ),
    );
  return page(
    <>
      <mark className="pt first makeup-name">{made!.name}</mark>
      <br />
      구성을 받았어요
    </>,
    <>
      <p>
        {error
          ? `추가하면 새 프로젝트가 돼요. ${datesToSet(made!)}`
          : `${__APP_NAME__}는 할 일에 시간을 정해 두고 집중한 만큼 채워 가는 플래너예요. 추가하면 이 구성으로 바로 시작해요.`}
      </p>
      <div className="makeup-heading">
        <b>{counts(made!)}</b>
      </div>
      <Contents made={made!} notes />
      {!error && datesToSet(made!) && <p className="form-hint makeup-after">{datesToSet(made!)}</p>}
      <Elsewhere link={linkOf(code!)} />
      {error && !locked && <p className="field-error">{error}</p>}
    </>,
    <>
      <button className={phone ? 'secondary' : 'muted-button'} onClick={forget}>
        나중에
      </button>
      <button
        className="primary"
        disabled={!!error && !locked}
        onClick={() => choose('project', locked)}
      >
        내 {__APP_NAME__}에 추가
      </button>
    </>,
  );
}

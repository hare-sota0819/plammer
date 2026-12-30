import { useState, type CSSProperties } from 'react';
import type { Snapshot } from './types';
import { calendarWords } from './own-events';
import { Choice, Section, Toggle } from './StudySettings';
import { errors } from './utils';

const api = window.focusdesk;

/**
 * Starts Google's sign-in in the browser. While the app waits for it the button gives way to a
 * note and a way to call it off, so a closed browser tab never leaves the app stuck.
 */
export function GoogleConnect({
  data,
  label = 'Google 계정 연결',
  quiet = false,
  onDone,
  onError,
}: {
  data: Snapshot;
  label?: string;
  /** The outlined button of a settings row, where the window has its own first button. */
  quiet?: boolean;
  onDone?: () => void;
  onError: (message: string) => void;
}) {
  if (data.google.waiting)
    return (
      <div className="google-waiting" role="status">
        <p>
          브라우저에서 Google 로그인을 마치면 자동으로 돌아와요.
          <br />
          <small>
            검수 전 앱이라 ‘확인되지 않은 앱’ 화면이 나오면 ‘고급’을 누르고 이동 링크로 계속하세요.
          </small>
        </p>
        <button
          type="button"
          className="secondary"
          onClick={() => void api.command('google:cancel')}
        >
          취소
        </button>
      </div>
    );
  return (
    <button
      type="button"
      className={quiet ? 'secondary' : 'primary'}
      onClick={() => {
        onError('');
        api.command('google:connect').then(
          () => onDone?.(),
          (error) => onError(errors(error)),
        );
      }}
    >
      {label}
    </button>
  );
}

/** Settings → Google 캘린더: sign in, choose the calendars, sign out. */
export default function GoogleSettings({ data }: { data: Snapshot }) {
  const google = data.google,
    settings = data.settings;
  const connected = !!settings.googleEnabled && google.connected;
  const [clientId, setClientId] = useState(''),
    [secret, setSecret] = useState(''),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [failure, setFailure] = useState('');
  async function perform(fn: () => Promise<void>) {
    setBusy(true);
    setMessage('');
    setFailure('');
    try {
      await fn();
    } catch (error) {
      setFailure(errors(error));
    } finally {
      setBusy(false);
    }
  }
  const primary = google.calendars.find((calendar) => calendar.primary);
  /** Whether a calendar's events are shown: as it was ticked here, or as it is in Google Calendar. */
  const shows = (calendar: (typeof google.calendars)[number]) =>
    settings.googleCalendars?.[calendar.id] ??
    (settings.googleCalendarId ? calendar.id === settings.googleCalendarId : calendar.selected);
  // A tick is there at once; what it brings in follows.
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const tick = (id: string, on: boolean) => {
    setTicks((old) => ({ ...old, [id]: on }));
    setFailure('');
    api
      .command('settings:update', {
        googleCalendars: Object.fromEntries(
          google.calendars.map((calendar) => [
            calendar.id,
            calendar.id === id ? on : (ticks[calendar.id] ?? shows(calendar)),
          ]),
        ),
      })
      .then(() => api.command('google:sync'))
      .catch((error) => setFailure(errors(error)));
  };
  const save = (patch: Partial<Snapshot['settings']>) =>
    void api.command('settings:update', patch).catch((error) => setFailure(errors(error)));
  const problem = failure || (!message && google.error) || '';
  const broken = connected && !!problem;
  return (
    <Section
      page="google"
      title="Google 캘린더"
      status={broken ? '연결 오류' : connected ? '연결됨' : '미연결'}
      tone={broken ? 'bad' : connected ? 'ok' : undefined}
    >
      <p className="settings-description">
        Google 캘린더의 일정이 하루 시간표와 달력에 함께 보여요. 여기서 만들고 고치고 삭제하면
        Google 캘린더에서도 그대로 바뀌어요. 집중 기록은 캘린더에 쓰지 않아요.
      </p>
      {!google.available ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void perform(async () => {
              await api.command('google:client', { clientId, clientSecret: secret });
              setClientId('');
              setSecret('');
              setMessage('연결 정보를 저장했어요. 이제 Google 계정을 연결할 수 있어요.');
            });
          }}
        >
          <p className="settings-description">
            이 빌드에는 Google 연결 정보가 들어 있지 않아요. Google Cloud에서 만든 ‘데스크톱 앱’
            OAuth 클라이언트를 넣으면 연결할 수 있어요.
          </p>
          <label className="setting-row study-field">
            <span>클라이언트 ID</span>
            <input
              aria-label="클라이언트 ID"
              placeholder="….apps.googleusercontent.com"
              value={clientId}
              onChange={(event) => setClientId(event.target.value)}
            />
          </label>
          <label className="setting-row study-field">
            <span>클라이언트 보안 비밀번호</span>
            <input
              aria-label="클라이언트 보안 비밀번호"
              type="password"
              value={secret}
              onChange={(event) => setSecret(event.target.value)}
            />
          </label>
          <div className="settings-buttons">
            <button className="secondary" disabled={busy || !clientId.trim()}>
              연결 정보 저장
            </button>
          </div>
        </form>
      ) : !connected ? (
        google.waiting ? (
          <GoogleConnect data={data} onError={setFailure} />
        ) : (
          <div className="setting-row">
            <span>계정</span>
            <GoogleConnect data={data} quiet onError={setFailure} />
          </div>
        )
      ) : (
        <>
          {google.accounts.map(({ slot, account, error }) => (
            <div className="google-account" key={slot}>
              <div className="setting-row">
                <span>
                  {account || 'Google 계정'}
                  {error && <small className="bad">{error}</small>}
                </span>
                <button
                  type="button"
                  className="text-button"
                  aria-label={`${account} 연결 해제`}
                  disabled={busy}
                  onClick={() =>
                    void perform(async () => {
                      await api.command('google:disconnect', { slot });
                      setMessage(
                        '연결을 해제했어요. Google 캘린더의 일정과 앱의 계획은 그대로 있어요.',
                      );
                    })
                  }
                >
                  연결 해제
                </button>
              </div>
              <div className="google-calendars" role="group" aria-label={`${account} 캘린더`}>
                {google.calendars
                  .filter((calendar) => (calendar.slot ?? 1) === slot)
                  .map((calendar) => (
                    <label
                      key={calendar.id}
                      className="pc"
                      style={{ '--pc': calendar.color || '#8a8a88' } as CSSProperties}
                    >
                      <input
                        type="checkbox"
                        checked={ticks[calendar.id] ?? shows(calendar)}
                        onChange={(event) => tick(calendar.id, event.target.checked)}
                      />
                      <span>{calendar.own ? 'Google 캘린더' : calendar.title}</span>
                      {!calendar.writable && <small>보기만</small>}
                    </label>
                  ))}
              </div>
            </div>
          ))}
          <div className="setting-row">
            <span>
              다른 계정
              <small>학교 계정과 개인 계정의 일정을 함께 볼 수 있어요.</small>
            </span>
            <GoogleConnect data={data} label="계정 추가" quiet onError={setFailure} />
          </div>
          <Choice
            label="시간 계획을 넣을 캘린더"
            value={settings.googlePlanCalendarId || ''}
            options={[
              ['', primary ? calendarWords(primary.title, google) : 'Google 캘린더'],
              ...google.calendars
                .filter((calendar) => calendar.writable && !calendar.primary)
                .map(({ id, title }) => [id, calendarWords(title, google)] as [string, string]),
            ]}
            onChange={(googlePlanCalendarId) => save({ googlePlanCalendarId })}
          />
          <Toggle
            label="새 시간 계획을 Google 캘린더에도 넣기"
            hint="계획을 만들 때마다 바꿀 수도 있어요. 계획을 삭제하면 Google 캘린더의 일정도 삭제돼요."
            checked={settings.googlePlans}
            onChange={(googlePlans) => save({ googlePlans })}
          />
          <div className="settings-buttons">
            {google.lastSync && (
              <span>
                마지막 동기화 {new Date(google.lastSync).toLocaleString('ko-KR')} · 5분마다 다시
                확인해요
              </span>
            )}
            <button
              className="secondary"
              disabled={busy || google.busy}
              onClick={() =>
                void perform(async () => {
                  await api.command('google:sync');
                  setMessage('동기화했어요.');
                })
              }
            >
              지금 동기화
            </button>
          </div>
        </>
      )}
      {(problem || message) && (
        <p className={`settings-message ${problem ? 'bad' : ''}`} role="status">
          {problem || message}
        </p>
      )}
      {google.ownClient && (
        <div className="setting-row">
          <span>직접 넣은 연결 정보를 쓰고 있어요.</span>
          <button
            type="button"
            className="muted-button"
            disabled={busy || connected}
            onClick={() =>
              void perform(async () => {
                await api.command('google:client', { clientId: '' });
              })
            }
          >
            연결 정보 지우기
          </button>
        </div>
      )}
    </Section>
  );
}

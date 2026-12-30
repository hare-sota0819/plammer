const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomBytes } = require('node:crypto');
const brand = require('./brand.cjs');
const { calendarOf, eventOf } = require('./google-read.cjs');
const { googleEvents, GRACE } = require('./google-events.cjs');

// Google Calendar for any desktop: the events are shown beside the day's focus records, and a time
// plan can be copied into a calendar. Sign-in is OAuth for installed apps: the system browser,
// a one-off listener on 127.0.0.1 for the answer, and PKCE so a stolen code is useless.
const SCOPES = [
  // The calendars the user follows, to choose which ones to show.
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  // Their events: read for the timeline, and written for the plans the user chooses to copy.
  'https://www.googleapis.com/auth/calendar.events',
];
// Asked for only once the user wants a colour of their own to be the same in Google Calendar: the
// calendars themselves, whose list of colours the new one has to join.
const COLOUR_SCOPE = 'https://www.googleapis.com/auth/calendar.calendars';
const LOGIN_TIMEOUT = 5 * 60000;
// The timeline shows a month back and two months ahead, as it does for Apple's calendar.
const PAST_DAYS = 30,
  FUTURE_DAYS = 60;
// A month turned to in the calendar is read too, this far from today.
const REACH_DAYS = 400;
const DAY = 86400000;
const base64url = (buffer) => buffer.toString('base64url');

/** Where to reach Google. Tests point the app at a local fake instead. */
function endpoints(testing) {
  const fake = testing && process.env.ARCHIVE_GOOGLE_BASE;
  return fake
    ? {
        auth: `${fake}/auth`,
        token: `${fake}/token`,
        revoke: `${fake}/revoke`,
        api: `${fake}/calendar/v3`,
      }
    : {
        auth: 'https://accounts.google.com/o/oauth2/v2/auth',
        token: 'https://oauth2.googleapis.com/token',
        revoke: 'https://oauth2.googleapis.com/revoke',
        api: 'https://www.googleapis.com/calendar/v3',
      };
}

/** Nobody answered: what was to be done can be done later, unlike a refusal. */
function outOfReach() {
  const error = new Error('Google에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.');
  error.offline = true;
  return error;
}

class GoogleCalendar {
  /**
   * @param {object} store The app's store, for preferences and plans.
   * @param {object} options userData: the data folder; appPath: where a bundled client sits;
   *   safeStorage: Electron's, to keep the sign-in encrypted; open: opens the system browser;
   *   onChange: called when the state shown to the user changes; movePlan: puts a plan at the
   *   times its event was moved to; slot: which of several accounts this is, from 1; holds:
   *   whether a calendar is this account's to answer for; testing: test mode.
   */
  constructor(
    store,
    {
      userData,
      appPath,
      safeStorage,
      open,
      onChange,
      movePlan,
      slot = 1,
      holds = () => true,
      testing = false,
    },
  ) {
    this.store = store;
    this.slot = slot;
    this.holds = holds;
    this.userData = userData;
    this.appPath = appPath;
    this.safeStorage = safeStorage;
    this.open = open;
    this.onChange = onChange || (() => {});
    this.movePlan = movePlan || ((id, times) => store.movePlan(id, times));
    this.testing = testing;
    this.urls = endpoints(testing);
    this.busy = false;
    this.login = null;
    this.access = null;
    this.lastTry = 0;
    // The events as Google sent them, by the name they have here: what a change is made to.
    this.raw = new Map();
    // Changed here while a sync was under way: what that sync read of them is already old.
    this.touched = new Map();
    // How each series that was opened repeats, by its name in Google.
    this.rules = new Map();
    // The colours each of the user's calendars has besides Google's eleven, by their names there.
    this.labels = new Map();
    // When Google says the copy of a plan was last written from here.
    this.pushed = new Map();
    this.again = false;
    // Months further off that were turned to in the calendar.
    this.looked = null;
    const saved = this.readToken();
    this.state = {
      available: !!this.client(),
      // The client in use was typed in by the user rather than shipped with the app.
      ownClient: !this.bundledClient() && !!this.userClient(),
      connected: !!saved,
      account: saved?.account || '',
      // Whether colours may be added to its calendars.
      colours: !!saved?.colours,
      calendars: [],
      events: [],
      // From when to when the events were read.
      range: null,
      lastSync: null,
      error: null,
      waiting: false,
    };
  }

  // The OAuth client. Release builds carry one; a build without it can be given one in settings.
  bundledClient() {
    if (this.testing)
      return process.env.ARCHIVE_GOOGLE_CLIENT_ID
        ? {
            clientId: process.env.ARCHIVE_GOOGLE_CLIENT_ID,
            clientSecret: process.env.ARCHIVE_GOOGLE_CLIENT_SECRET || '',
          }
        : null;
    if (process.env.ARCHIVE_GOOGLE_CLIENT_ID)
      return {
        clientId: process.env.ARCHIVE_GOOGLE_CLIENT_ID,
        clientSecret: process.env.ARCHIVE_GOOGLE_CLIENT_SECRET || '',
      };
    return this.readClient(path.join(this.appPath, 'electron', 'google-client.json'));
  }
  userClient() {
    return this.readClient(path.join(this.userData, 'google-client.json'));
  }
  client() {
    return this.bundledClient() || this.userClient();
  }
  readClient(file) {
    try {
      const value = JSON.parse(fs.readFileSync(file, 'utf8'));
      return typeof value.clientId === 'string' && value.clientId.trim()
        ? { clientId: value.clientId.trim(), clientSecret: String(value.clientSecret || '').trim() }
        : null;
    } catch {
      return null;
    }
  }
  /** Keeps a client typed into settings; an empty ID removes it. */
  setClient({ clientId = '', clientSecret = '' }) {
    const file = path.join(this.userData, 'google-client.json');
    const id = String(clientId).trim(),
      secret = String(clientSecret).trim();
    if (!id) fs.rmSync(file, { force: true });
    else {
      if (!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(id) || id.length > 200)
        throw new Error('클라이언트 ID는 ….apps.googleusercontent.com 형태예요.');
      if (secret.length > 200) throw new Error('클라이언트 보안 비밀번호를 확인해 주세요.');
      fs.writeFileSync(file, JSON.stringify({ clientId: id, clientSecret: secret }), {
        mode: 0o600,
      });
    }
    this.state = {
      ...this.state,
      available: !!this.client(),
      ownClient: !this.bundledClient() && !!this.userClient(),
    };
    return this.publicState();
  }

  // The sign-in stays on this computer, encrypted by the system where it can be.
  tokenFile() {
    return path.join(
      this.userData,
      this.slot === 1 ? 'google-token.bin' : `google-token-${this.slot}.bin`,
    );
  }
  readToken() {
    try {
      const raw = fs.readFileSync(this.tokenFile());
      const text =
        raw[0] === 0x7b // '{': written in the clear, where the system offers no encryption
          ? raw.toString('utf8')
          : this.safeStorage.decryptString(raw);
      const value = JSON.parse(text);
      return value.refreshToken ? value : null;
    } catch {
      return null;
    }
  }
  writeToken(value) {
    const text = JSON.stringify(value);
    const data = this.safeStorage?.isEncryptionAvailable?.()
      ? this.safeStorage.encryptString(text)
      : Buffer.from(text, 'utf8');
    fs.writeFileSync(this.tokenFile(), data, { mode: 0o600 });
  }
  forget() {
    fs.rmSync(this.tokenFile(), { force: true });
    this.access = null;
    this.raw.clear();
    this.rules.clear();
    this.labels.clear();
    this.state = {
      ...this.state,
      connected: false,
      account: '',
      colours: false,
      calendars: [],
      events: [],
      range: null,
    };
  }

  publicState() {
    const { events } = this.state,
      going = this.orders().length > 0;
    return {
      ...this.state,
      // One that is being deleted is not shown while it can still be taken back.
      events: going ? events.filter((event) => !this.going(event)) : events,
      busy: this.busy,
    };
  }
  /** The calendars whose events are shown: the ones ticked in Google, but for what was chosen here. */
  shown(calendars = this.state.calendars) {
    const prefs = this.store.getSetting('preferences', {}),
      chosen = prefs.googleCalendars || {};
    return calendars.filter(
      (calendar) =>
        chosen[calendar.id] ??
        (prefs.googleCalendarId ? calendar.id === prefs.googleCalendarId : calendar.selected),
    );
  }
  enabled() {
    return !!this.store.getSetting('preferences', {}).googleEnabled && this.state.connected;
  }

  /**
   * Opens Google's sign-in in the browser and waits, up to five minutes, for the answer. With
   * `colours` the account that is connected is asked for that permission too; until it has been
   * given, everything goes on with the sign-in there was.
   */
  async connect({ colours = false } = {}) {
    const scopes = colours || this.state.colours ? [...SCOPES, COLOUR_SCOPE] : SCOPES,
      before = this.access;
    const client = this.client();
    if (!client) throw new Error('이 빌드에는 Google 연결 정보가 없어요. 설정에서 넣어 주세요.');
    this.cancel();
    const verifier = base64url(randomBytes(32)),
      state = base64url(randomBytes(16));
    const challenge = base64url(createHash('sha256').update(verifier).digest());
    const server = http.createServer();
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const redirect = `http://127.0.0.1:${server.address().port}`;
    const login = { server, cancelled: false };
    this.login = login;
    this.state = { ...this.state, waiting: true, error: null };
    this.onChange();
    try {
      const answer = new Promise((resolve, reject) => {
        login.reject = reject;
        login.timer = setTimeout(
          () => reject(new Error('5분 안에 로그인을 마치지 않아 연결을 멈췄어요.')),
          LOGIN_TIMEOUT,
        );
        server.on('request', (request, response) => {
          const url = new URL(request.url, redirect);
          if (url.pathname !== '/') {
            response.writeHead(404).end();
            return;
          }
          const ok = url.searchParams.get('state') === state && url.searchParams.get('code');
          const page = (title, body) =>
            `<!doctype html><meta charset="utf-8"><title>${brand.name}</title><body style="font:16px/1.6 system-ui,sans-serif;padding:48px;color:#111"><h1 style="font-size:20px">${title}</h1><p>${body}</p></body>`;
          response.writeHead(ok ? 200 : 400, { 'Content-Type': 'text/html; charset=utf-8' });
          response.end(
            ok
              ? page(`${brand.name}에 연결했어요`, '이 창을 닫고 앱으로 돌아가세요.')
              : page('연결하지 못했어요', '앱에서 다시 시도해 주세요.'),
          );
          if (ok) resolve(url.searchParams.get('code'));
          else if (url.searchParams.get('error') === 'access_denied')
            reject(new Error('Google에서 허용하지 않아 연결을 멈췄어요.'));
          else if (url.searchParams.get('state') !== state)
            reject(new Error('다른 로그인 응답이 와서 연결을 멈췄어요. 다시 시도해 주세요.'));
          else reject(new Error('Google 로그인 응답을 읽지 못했어요.'));
        });
      });
      const query = new URLSearchParams({
        client_id: client.clientId,
        redirect_uri: redirect,
        response_type: 'code',
        scope: scopes.join(' '),
        code_challenge: challenge,
        code_challenge_method: 'S256',
        state,
        access_type: 'offline',
        // Always ask, so Google hands over a refresh token even to an account that agreed before.
        prompt: 'consent',
        // The same account, not another one the browser happens to be signed in to.
        ...(colours && this.state.account ? { login_hint: this.state.account } : {}),
      });
      await this.open(`${this.urls.auth}?${query}`);
      const code = await answer;
      const token = await this.post(this.urls.token, {
        client_id: client.clientId,
        ...(client.clientSecret ? { client_secret: client.clientSecret } : {}),
        code,
        code_verifier: verifier,
        grant_type: 'authorization_code',
        redirect_uri: redirect,
      });
      // Google lets the user untick a permission on its consent page.
      const granted = String(token.scope || scopes.join(' ')).split(' ');
      if (colours && !granted.includes(COLOUR_SCOPE))
        throw new Error(
          '캘린더 권한에 체크하지 않아서 색은 가까운 색으로 남아요. 연결은 그대로예요.',
        );
      if (!SCOPES.every((scope) => granted.includes(scope)))
        throw new Error(
          '캘린더 목록 보기와 일정 보기·수정을 모두 허용해야 연결돼요. 다시 연결하면서 두 항목에 체크해 주세요.',
        );
      if (!token.refresh_token)
        throw new Error('Google이 로그인 정보를 주지 않았어요. 다시 연결해 주세요.');
      this.access = {
        token: token.access_token,
        expires: Date.now() + (Number(token.expires_in) || 3600) * 1000,
      };
      const may = granted.includes(COLOUR_SCOPE);
      if (colours) {
        // The new sign-in takes the place of the old one only if it is the same person's.
        const primary = (await this.calendarList()).find((calendar) => calendar.primary);
        if (primary?.id !== this.state.account)
          throw new Error(`${this.state.account} 계정으로 허락해 주세요. 연결은 그대로예요.`);
      } else {
        this.writeToken({ refreshToken: token.refresh_token, account: '', colours: may });
        this.state = { ...this.state, connected: true, error: null };
        await this.loadCalendars();
        const primary = this.state.calendars.find((calendar) => calendar.primary);
        this.state.account = primary?.id || '';
      }
      this.state.colours = may;
      this.writeToken({
        refreshToken: token.refresh_token,
        account: this.state.account,
        colours: may,
      });
      return this.publicState();
    } catch (error) {
      if (colours) {
        // Nothing has changed: what there was is what there is.
        this.access = before;
        throw login.cancelled ? new Error('허락을 취소했어요. 연결은 그대로예요.') : error;
      }
      if (login.cancelled) throw new Error('연결을 취소했어요.');
      this.state.error = error.message;
      throw error;
    } finally {
      clearTimeout(login.timer);
      server.close();
      if (this.login === login) this.login = null;
      this.state.waiting = false;
      this.onChange();
    }
  }
  /** Asks for the permission to add colours, then gives every event waiting for one its own. */
  async allowColours() {
    if (!this.state.connected) throw new Error('Google 캘린더가 연결되어 있지 않아요.');
    if (!this.state.colours) await this.connect({ colours: true });
    await this.dressAll();
    return this.publicState();
  }
  /** The permission was taken away in the Google account: the nearest colours it is again. */
  losesColours() {
    const saved = this.readToken();
    this.state.colours = false;
    if (saved) this.writeToken({ ...saved, colours: false });
    this.onChange();
  }
  cancel() {
    const login = this.login;
    if (!login) return;
    login.cancelled = true;
    login.reject?.(new Error('연결을 취소했어요.'));
    login.server.close();
    this.login = null;
  }

  /** Signs out: tells Google to forget this app's access, then forgets it here. */
  async disconnect() {
    const saved = this.readToken();
    this.forget();
    this.state.error = null;
    if (saved)
      await this.post(this.urls.revoke, { token: saved.refreshToken }).catch(() => {
        // Already revoked, or offline: either way nothing is kept here any more.
      });
    return this.publicState();
  }

  async post(url, fields) {
    let response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(fields),
      });
    } catch {
      throw outOfReach();
    }
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(
        body.error === 'invalid_grant'
          ? 'Google 연결이 끊겼어요. 설정에서 다시 연결해 주세요.'
          : body.error === 'invalid_client'
            ? 'Google 연결 정보(클라이언트)가 올바르지 않아요.'
            : `Google 로그인에 실패했어요 (${body.error_description || body.error || response.status}).`,
      );
      error.code = body.error;
      throw error;
    }
    return body;
  }
  async token() {
    if (this.access && this.access.expires - 60000 > Date.now()) return this.access.token;
    const saved = this.readToken(),
      client = this.client();
    if (!saved || !client) {
      this.forget();
      throw new Error('Google 캘린더가 연결되어 있지 않아요.');
    }
    try {
      const token = await this.post(this.urls.token, {
        client_id: client.clientId,
        ...(client.clientSecret ? { client_secret: client.clientSecret } : {}),
        refresh_token: saved.refreshToken,
        grant_type: 'refresh_token',
      });
      this.access = {
        token: token.access_token,
        expires: Date.now() + (Number(token.expires_in) || 3600) * 1000,
      };
      return this.access.token;
    } catch (error) {
      // Revoked from the Google account, or expired: signing in again is the only way back.
      if (error.code === 'invalid_grant') this.forget();
      throw error;
    }
  }
  async api(pathname, { method = 'GET', query, body, tag } = {}, retried = false) {
    const url = `${this.urls.api}${pathname}${query ? `?${new URLSearchParams(query)}` : ''}`;
    let response;
    try {
      response = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${await this.token()}`,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          // Only over the version that was seen; Google refuses with 412 when there is a newer one.
          ...(tag ? { 'If-Match': tag } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(30000),
      });
    } catch (error) {
      if (error.message.startsWith('Google')) throw error;
      throw outOfReach();
    }
    if (response.status === 401 && !retried) {
      this.access = null;
      return this.api(pathname, { method, query, body, tag }, true);
    }
    if (response.status === 204) return null;
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(
        response.status === 403
          ? `Google 캘린더가 요청을 거절했어요 (${result.error?.message || '권한 없음'}).`
          : `Google 캘린더 요청에 실패했어요 (${result.error?.message || response.status}).`,
      );
      error.status = response.status;
      throw error;
    }
    return result;
  }

  async calendarList() {
    const items = [];
    let page = '';
    for (let round = 0; round < 5; round++) {
      const result = await this.api('/users/me/calendarList', {
        query: { maxResults: '250', ...(page ? { pageToken: page } : {}) },
      });
      items.push(...(result.items || []));
      page = result.nextPageToken || '';
      if (!page) break;
    }
    return items.filter((item) => !item.deleted).map(calendarOf);
  }
  async loadCalendars() {
    this.state.calendars = await this.calendarList();
    return this.state.calendars;
  }
  /** Reads the colours that were added to the user's own calendars, here or in Google. */
  async loadLabels(calendars) {
    if (!this.state.colours) return calendars;
    for (const calendar of calendars) {
      if (!calendar.mine) continue;
      try {
        const { labelProperties } = await this.api(`/calendars/${encodeURIComponent(calendar.id)}`);
        this.labels.set(
          calendar.id,
          Object.fromEntries(
            (labelProperties?.eventLabels || [])
              .filter((label) => /^#[0-9a-f]{6}$/i.test(label.backgroundColor || ''))
              .map((label) => [label.id, label.backgroundColor.toLowerCase()]),
          ),
        );
      } catch (error) {
        if (error.offline) throw error;
        if (error.status === 403) {
          this.losesColours();
          break;
        }
      }
    }
    return calendars.map((calendar) => ({
      ...calendar,
      labels: this.labels.get(calendar.id) || {},
    }));
  }

  /**
   * Reads the events of the chosen calendar, or of every calendar ticked in Google Calendar.
   * Runs at most every `minAge` milliseconds unless forced: a change made here always forces one.
   */
  async sync({ force = false, minAge = 5 * 60000 } = {}) {
    if (!this.enabled()) return this.publicState();
    // Asked for in the middle of one, it is done once more after that: what this one read may
    // already be old.
    if (this.busy) {
      this.again ||= force;
      return this.publicState();
    }
    if (!force && Date.now() - this.lastTry < minAge) return this.publicState();
    this.busy = true;
    this.lastTry = Date.now();
    this.touched.clear();
    this.onChange();
    try {
      await this.catchUp();
      const chosen = await this.loadLabels(this.shown(await this.loadCalendars()));
      const { start, end } = this.range();
      const events = [],
        raw = new Map(),
        errors = [];
      for (const calendar of chosen) {
        try {
          let page = '';
          for (let round = 0; round < 5; round++) {
            const result = await this.api(`/calendars/${encodeURIComponent(calendar.id)}/events`, {
              query: {
                timeMin: new Date(start).toISOString(),
                timeMax: new Date(end).toISOString(),
                singleEvents: 'true',
                orderBy: 'startTime',
                maxResults: '2500',
                ...(page ? { pageToken: page } : {}),
              },
            });
            for (const item of result.items || []) {
              const event = eventOf(item, calendar);
              if (!event) continue;
              const newer = this.touched.get(event.id);
              raw.set(event.id, { item: newer?.item || item, calendar });
              events.push(newer?.event || event);
            }
            page = result.nextPageToken || '';
            if (!page) break;
          }
        } catch (error) {
          errors.push(`${calendar.title}: ${error.message}`);
        }
      }
      this.raw = raw;
      this.state.events = events;
      this.state.range = { start, end };
      this.followPlans(events);
      if (errors.length) throw new Error(errors.join('\n'));
      this.state.lastSync = Date.now();
      this.state.error = null;
    } catch (error) {
      this.state.error = error.message;
      throw error;
    } finally {
      this.busy = false;
      this.onChange();
      if (this.again) {
        this.again = false;
        setImmediate(() => void this.sync({ force: true }).catch(() => {}));
      }
    }
    return this.publicState();
  }
  /** The days that are read: around today, and out to the months that were turned to. */
  range() {
    const now = Date.now(),
      { start = Infinity, end = -Infinity } = this.looked || {};
    return {
      start: Math.min(now - PAST_DAYS * DAY, Math.max(start, now - REACH_DAYS * DAY)),
      end: Math.max(now + FUTURE_DAYS * DAY, Math.min(end, now + REACH_DAYS * DAY)),
    };
  }
  /** Reads a month further off as well, once it is turned to in the calendar. */
  async look({ start, end }) {
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start)
      throw new Error('달력의 날짜를 확인해 주세요.');
    const before = this.range(),
      { looked } = this;
    this.looked = {
      start: Math.min(start, looked?.start ?? start),
      end: Math.max(end, looked?.end ?? end),
    };
    const after = this.range();
    // The range goes along with the clock; an hour more or less is nothing new.
    if (before.start - after.start < 3600000 && after.end - before.end < 3600000)
      return this.publicState();
    return this.sync({ force: true });
  }

  /** Takes in one event as Google answered with it, without reading everything again. */
  put(item, calendar) {
    const event = eventOf(item, calendar),
      id = `google:${calendar.id}:${item.id}`;
    if (!event) {
      this.drop(id);
      return null;
    }
    this.raw.set(id, { item, calendar });
    if (this.busy) this.touched.set(id, { item, event });
    const at = this.state.events.findIndex((one) => one.id === id);
    this.state.events =
      at < 0
        ? [...this.state.events, event]
        : this.state.events.map((one, index) => (index === at ? event : one));
    return event;
  }
  drop(id) {
    this.raw.delete(id);
    this.state.events = this.state.events.filter((event) => event.id !== id);
  }
  /** Its page in Google Calendar, only ever one of Google's own. */
  pageOf(id) {
    const link = this.raw.get(String(id || ''))?.item.htmlLink || '';
    return /^https:\/\/(www|calendar)\.google\.com\/calendar\//.test(link)
      ? link
      : 'https://calendar.google.com/';
  }

  /** Where an event is held, when that is a page: whoever wrote it, only an https one is opened. */
  placeOf(id) {
    const place = String(this.raw.get(String(id || ''))?.item.location || '').trim();
    try {
      return !/\s/.test(place) && new URL(place).protocol === 'https:' ? new URL(place).href : '';
    } catch {
      return '';
    }
  }

  /**
   * A plan whose event was moved in Google Calendar follows it. The times each event was last
   * seen at are written down, so that only a move made there counts: an event that is behind
   * because the plan was moved here, with Google out of reach, never pulls the plan back.
   */
  followPlans(events) {
    const seen = this.store.getSetting('googlePlanTimes', {}),
      next = {};
    for (const plan of this.store.plans()) {
      if (!plan.googleEventId) continue;
      const event = events.find(
        (item) => item.planId === plan.id && item.id.endsWith(`:${plan.googleEventId}`),
      );
      const last = seen[plan.id];
      if (!event || event.allDay) {
        if (last) next[plan.id] = last;
        continue;
      }
      const times = [event.start, event.end];
      // Read before the last change made here had got through: that change is the newer one.
      const written = this.pushed.get(plan.googleEventId),
        read = Date.parse(this.raw.get(event.id)?.item.updated);
      if (written && read < written) {
        if (last) next[plan.id] = last;
        continue;
      }
      next[plan.id] = times;
      if (!last || (last[0] === times[0] && last[1] === times[1])) continue;
      try {
        this.movePlan(plan.id, { startAt: event.start, endAt: event.end });
      } catch {
        /* times no plan can have, such as two minutes or three days: it stays where it is */
      }
    }
    if (JSON.stringify(next) !== JSON.stringify(seen))
      this.store.setSetting('googlePlanTimes', next);
  }

  /** The calendar new plans go to: the one chosen in settings, or the account's own. */
  planCalendar() {
    return this.store.getSetting('preferences', {}).googlePlanCalendarId || 'primary';
  }
  /** Copies a time plan into Google Calendar and returns where it went. */
  async addPlan(plan, task) {
    const calendarId = this.planCalendar(),
      where = `/calendars/${encodeURIComponent(calendarId)}/events`,
      // Named after the plan: asked twice because the first answer got lost, Google still makes
      // one. (It takes the letters a to v and digits.)
      id = `plan${plan.id.replaceAll('-', '')}`;
    const make = (name) =>
      this.api(where, {
        method: 'POST',
        body: {
          ...name,
          summary: task.title,
          description: [task.notes, `${brand.name}에서 만든 시간 계획`]
            .filter(Boolean)
            .join('\n\n'),
          start: { dateTime: new Date(plan.startAt).toISOString() },
          end: { dateTime: new Date(plan.endAt).toISOString() },
          extendedProperties: { private: { archivePlanId: plan.id } },
        },
      });
    let event;
    try {
      event = await make({ id });
    } catch (error) {
      if (error.status !== 409) throw error;
      const there = await this.api(`${where}/${id}`).catch(() => null);
      if (there && there.status !== 'cancelled')
        return this.changePlan({ ...plan, googleEventId: id, googleCalendarId: calendarId }, task, {
          title: true,
        });
      // Deleted in Google once: the name stays taken.
      event = await make({});
    }
    this.written(plan, event);
    return { googleEventId: event.id, googleCalendarId: calendarId };
  }
  /** Notes when a plan's copy was written and where it stands, for `followPlans` to go by. */
  written(plan, event) {
    this.pushed.set(event.id, Date.parse(event.updated) || 0);
    this.store.setSetting('googlePlanTimes', {
      ...this.store.getSetting('googlePlanTimes', {}),
      [plan.id]: [plan.startAt, plan.endAt],
    });
  }
  eventPath(plan) {
    return `/calendars/${encodeURIComponent(plan.googleCalendarId || 'primary')}/events/${encodeURIComponent(plan.googleEventId)}`;
  }
  /**
   * Brings a plan's copy to where the plan is, or to its task's new name with `title`. It stays
   * the same event, with whatever was added to it in Google; one that was deleted there is made
   * again.
   */
  async changePlan(plan, task, { title = false } = {}) {
    let event = null;
    try {
      event = await this.api(this.eventPath(plan), {
        method: 'PATCH',
        query: { sendUpdates: 'none' },
        body: {
          ...(title ? { summary: task.title } : {}),
          start: { dateTime: new Date(plan.startAt).toISOString(), date: null },
          end: { dateTime: new Date(plan.endAt).toISOString(), date: null },
        },
      });
    } catch (error) {
      if (error.status !== 404 && error.status !== 410) throw error;
    }
    if (!event || event.status === 'cancelled') return this.addPlan(plan, task);
    this.written(plan, event);
    return { googleEventId: plan.googleEventId, googleCalendarId: plan.googleCalendarId };
  }
  async deletePlan(plan) {
    if (!plan.googleEventId) return;
    try {
      await this.api(this.eventPath(plan), { method: 'DELETE', query: { sendUpdates: 'none' } });
    } catch (error) {
      // Already deleted in Google Calendar.
      if (error.status !== 404 && error.status !== 410) throw error;
    }
  }

  // The app's own plans are changed here whether Google answers or not. What it has not heard of
  // yet is written down and told to it when it is back in reach.
  owed() {
    return { plans: {}, gone: [], ...this.store.getSetting('googleOwed', {}) };
  }
  /**
   * Carries a plan over to Google Calendar as it now is. Resolves to nothing when that is done,
   * to `googleLater` when Google is out of reach and it will be done then, and to `googleError`
   * when Google refused.
   */
  async carryPlan(id, { title = false } = {}) {
    const plan = this.store.plan(id),
      task = plan && this.store.task(plan.taskId),
      owed = this.owed();
    if (!task) return {};
    const before = owed.plans[id];
    title ||= !!before?.title;
    try {
      this.store.linkPlan(
        id,
        plan.googleEventId
          ? await this.changePlan(plan, task, { title })
          : await this.addPlan(plan, task),
      );
      if (before) {
        const { [id]: _, ...plans } = this.owed().plans;
        this.store.setSetting('googleOwed', { ...this.owed(), plans });
      }
      return {};
    } catch (error) {
      if (!error.offline) return { googleError: error.message };
      this.store.setSetting('googleOwed', {
        ...owed,
        plans: { ...owed.plans, [id]: { at: Date.now(), title } },
      });
      return { googleLater: true };
    }
  }
  /** A task's new name, on the copies of its plans from the days that are read. */
  async renamePlans(taskId) {
    const since = Date.now() - PAST_DAYS * DAY;
    for (const plan of this.store.plans())
      if (
        plan.taskId === taskId &&
        plan.googleEventId &&
        plan.endAt > since &&
        this.holds(plan.googleCalendarId)
      ) {
        const { googleError } = await this.carryPlan(plan.id, { title: true });
        if (googleError) return { googleError };
      }
    return {};
  }
  /** Takes the copy of a plan that is gone out of Google Calendar, now or when it is in reach. */
  async forgetPlan(plan) {
    try {
      await this.deletePlan(plan);
      return {};
    } catch (error) {
      if (!error.offline) return { googleError: error.message };
      const owed = this.owed(),
        { googleEventId, googleCalendarId } = plan;
      this.store.setSetting('googleOwed', {
        ...owed,
        gone: [...owed.gone, { googleEventId, googleCalendarId }].slice(-200),
      });
      return { googleLater: true };
    }
  }
  /** Tells Google what it missed. A plan that was also moved there, later, is left to follow it. */
  async catchUp() {
    const { plans, gone } = this.owed();
    for (const { held, at, calendarId } of this.orders())
      if (this.holds(calendarId) && Date.now() - at > GRACE) await this.carryOut(held);
    for (const one of gone) {
      if (!this.holds(one.googleCalendarId)) continue;
      await this.deletePlan(one);
      const owed = this.owed();
      this.store.setSetting('googleOwed', {
        ...owed,
        gone: owed.gone.filter((other) => other.googleEventId !== one.googleEventId),
      });
    }
    for (const [id, { at, title }] of Object.entries(plans)) {
      const plan = this.store.plan(id);
      if (!this.holds(plan?.googleCalendarId || this.planCalendar())) continue;
      let mine = !!plan;
      if (plan?.googleEventId) {
        const event = await this.api(this.eventPath(plan)).catch((error) => {
          if (error.offline) throw error;
          return null;
        });
        const last = this.store.getSetting('googlePlanTimes', {})[id],
          moved =
            !!event && !!last && Date.parse(event.start?.dateTime || event.start?.date) !== last[0];
        mine =
          !!event && event.status !== 'cancelled' && !(moved && Date.parse(event.updated) > at);
      }
      // Refused once more it is given up, rather than tried again for ever.
      const result = mine ? await this.carryPlan(id, { title }) : {};
      if (result.googleLater) return;
      const { [id]: _, ...rest } = this.owed().plans;
      this.store.setSetting('googleOwed', { ...this.owed(), plans: rest });
    }
  }
}

Object.assign(GoogleCalendar.prototype, googleEvents);
module.exports = { GoogleCalendar, eventOf, calendarOf, SCOPES };

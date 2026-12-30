// A stand-in for Google's sign-in and Calendar API, enough for the app's own calls. It checks
// what a real server would refuse: the wrong client, a PKCE verifier that does not match, a
// token that was never issued or has been revoked. Events have versions as Google's do: a change
// made with If-Match is refused once the event has changed, a guest may not change an event, and
// what happens to a repeating event happens to its days. `state.down` hangs up on every call, and
// `state.mails` lists the changes the guests would have been written to about.
const http = require('node:http');
const { createHash, randomBytes } = require('node:crypto');

const CLIENT_ID = 'test-client.apps.googleusercontent.com';
const CLIENT_SECRET = 'test-secret';
const SCOPES = [
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  'https://www.googleapis.com/auth/calendar.events',
];
// Asked for on its own, for adding colours to a calendar.
const COLOURS = 'https://www.googleapis.com/auth/calendar.calendars';

async function startFakeGoogle({ calendars, events }) {
  const state = {
    calendars,
    // calendar id → events
    events,
    codes: new Map(),
    refresh: new Set(),
    access: new Set(),
    revoked: [],
    created: [],
    deleted: [],
    moved: [],
    changed: [],
    mails: [],
    down: false,
    grants: [],
    // Set to grant fewer permissions than asked, as a user can on Google's consent page.
    granted: null,
    // The permissions each sign-in was given, by its tokens.
    may: new Map(),
    // The colours added to each calendar.
    labels: {},
  };
  const id = () => randomBytes(6).toString('hex');
  let clock = 0;
  /** A new version of an event, as every change of it makes one. */
  const stamp = (event) => {
    clock = Math.max(Date.now(), clock + 1);
    event.etag = `"${id()}"`;
    event.updated = new Date(clock).toISOString();
    return event;
  };
  for (const list of Object.values(events)) for (const event of list) event.etag || stamp(event);
  /** Objects are merged field by field and null takes one away, as a patch of Google's does. */
  const merge = (target, change) => {
    for (const [key, value] of Object.entries(change))
      if (value === null) delete target[key];
      else if (typeof value === 'object' && !Array.isArray(value))
        target[key] = merge({ ...target[key] }, value);
      else target[key] = value;
    return target;
  };
  // ---- Repeating events. Their days are worked out here the long way round, day by day, and not
  // with the app's own rules, so that the two check each other. Days a test wrote out itself, with
  // recurringEventId, are shown as they stand.
  const CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
  const timeOf = (point) =>
    point.dateTime ? Date.parse(point.dateTime) : new Date(`${point.date}T00:00:00`).getTime();
  const pad = (value) => String(value).padStart(2, '0');
  const dateOf = (time) => {
    const at = new Date(time);
    return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
  };
  const stampOf = (time) => new Date(time).toISOString().replace(/[-:]|\.\d+/g, '');
  function daysOf(master, list) {
    const line = master.recurrence.find((one) => one.startsWith('RRULE')),
      rule = Object.fromEntries(
        line
          .slice(6)
          .split(';')
          .map((part) => part.split('=')),
      ),
      allDay = !!master.start.date,
      first = new Date(timeOf(master.start)),
      length = timeOf(master.end) - timeOf(master.start),
      every = Number(rule.INTERVAL || 1),
      out = new Set(
        master.recurrence.filter((one) => one.startsWith('EXDATE')).map((one) => one.split(':')[1]),
      ),
      until = !rule.UNTIL
        ? Infinity
        : rule.UNTIL.includes('T')
          ? Date.parse(
              rule.UNTIL.replace(/(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z/, '$1-$2-$3T$4:$5:$6Z'),
            )
          : new Date(
              `${rule.UNTIL.slice(0, 4)}-${rule.UNTIL.slice(4, 6)}-${rule.UNTIL.slice(6)}T00:00:00`,
            ).getTime();
    const days = [];
    let count = 0;
    for (let n = 0; n < 900 && count < Number(rule.COUNT || 9999); n++) {
      const day = new Date(first);
      day.setDate(day.getDate() + n);
      if (day.getTime() > until) break;
      const week = Math.floor((n + first.getDay()) / 7),
        months = (day.getFullYear() - first.getFullYear()) * 12 + day.getMonth() - first.getMonth(),
        same = day.getDate() === first.getDate();
      const by = rule.BYDAY?.split(',') || [];
      const nth = (code) => {
        const place = Number(code.slice(0, -2)),
          after = new Date(day);
        after.setDate(after.getDate() + 7);
        return (
          CODES[day.getDay()] === code.slice(-2) &&
          (place < 0 ? after.getMonth() !== day.getMonth() : Math.ceil(day.getDate() / 7) === place)
        );
      };
      const hit =
        rule.FREQ === 'DAILY'
          ? n % every === 0
          : rule.FREQ === 'WEEKLY'
            ? week % every === 0 &&
              (by.length ? by.includes(CODES[day.getDay()]) : day.getDay() === first.getDay())
            : rule.FREQ === 'MONTHLY'
              ? months % every === 0 && (by.length ? by.some(nth) : same)
              : months % (12 * every) === 0 && same;
      if (!hit && n) continue;
      count++;
      const start = day.getTime(),
        name = allDay ? dateOf(start).replaceAll('-', '') : stampOf(start);
      if (out.has(name)) continue;
      const point = (time) =>
        allDay
          ? { date: dateOf(time) }
          : { dateTime: new Date(time).toISOString(), timeZone: master.start.timeZone };
      const id = `${master.id}_${name}`;
      days.push(
        list.find((one) => one.id === id) || {
          ...master,
          recurrence: undefined,
          id,
          recurringEventId: master.id,
          originalStartTime: point(start),
          start: point(start),
          end: point(start + length + 3600000).date
            ? { date: dateOf(start + length + 3600000) }
            : point(start + length),
        },
      );
    }
    return days;
  }
  /** A calendar as it is read: every event, a repeating one once for each of its days. */
  function reading(list) {
    const made = list
      .filter((event) => event.recurrence && event.status !== 'cancelled')
      .filter((master) => !list.some((one) => one.recurringEventId === master.id && !one.moved))
      .flatMap((master) => daysOf(master, list));
    const shown = new Set(made.map((event) => event.id));
    return [...list.filter((event) => !event.recurrence && !shown.has(event.id)), ...made];
  }
  /** One event by its name, a day of a series made real as soon as something happens to it. */
  function named(list, id) {
    const there = list.find((one) => one.id === id);
    if (there) return there;
    const day = reading(list).find((one) => one.id === id);
    if (!day) return undefined;
    const event = { ...day, moved: true };
    delete event.recurrence;
    list.push(event);
    return event;
  }
  const refuse = (response, status, message) => json(response, status, { error: { message } });
  const json = (response, status, body) => {
    response.writeHead(status, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(body));
  };
  const read = (request) =>
    new Promise((resolve) => {
      let body = '';
      request.on('data', (chunk) => (body += chunk));
      request.on('end', () => resolve(body));
    });
  const server = http.createServer(async (request, response) => {
    if (state.down) return request.socket.destroy();
    const url = new URL(request.url, 'http://127.0.0.1');
    const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    if (request.method === 'GET' && url.pathname === '/auth') {
      const query = url.searchParams;
      const redirect = query.get('redirect_uri') || '';
      if (
        query.get('client_id') !== CLIENT_ID ||
        query.get('code_challenge_method') !== 'S256' ||
        !/^http:\/\/127\.0\.0\.1:\d+$/.test(redirect) ||
        query.get('access_type') !== 'offline' ||
        !SCOPES.every((scope) => (query.get('scope') || '').split(' ').includes(scope))
      )
        return json(response, 400, { error: 'invalid_request' });
      const code = id();
      const scope = state.granted ?? query.get('scope');
      state.codes.set(code, { challenge: query.get('code_challenge'), redirect, scope });
      response.writeHead(302, {
        Location: `${redirect}?${new URLSearchParams({ code, state: query.get('state'), scope })}`,
      });
      return response.end();
    }
    if (request.method === 'POST' && url.pathname === '/token') {
      const form = new URLSearchParams(await read(request));
      state.grants.push(form.get('grant_type'));
      if (form.get('client_id') !== CLIENT_ID || form.get('client_secret') !== CLIENT_SECRET)
        return json(response, 401, { error: 'invalid_client' });
      if (form.get('grant_type') === 'authorization_code') {
        const issued = state.codes.get(form.get('code'));
        state.codes.delete(form.get('code'));
        const proof = createHash('sha256')
          .update(form.get('code_verifier') || '')
          .digest('base64url');
        if (!issued || issued.challenge !== proof || issued.redirect !== form.get('redirect_uri'))
          return json(response, 400, { error: 'invalid_grant' });
        const access = `a-${id()}`,
          refresh = `r-${id()}`;
        state.access.add(access);
        state.refresh.add(refresh);
        state.may.set(access, issued.scope).set(refresh, issued.scope);
        return json(response, 200, {
          access_token: access,
          refresh_token: refresh,
          expires_in: 3599,
          scope: issued.scope,
          token_type: 'Bearer',
        });
      }
      if (form.get('grant_type') === 'refresh_token') {
        if (!state.refresh.has(form.get('refresh_token')))
          return json(response, 400, { error: 'invalid_grant' });
        const access = `a-${id()}`,
          scope = state.may.get(form.get('refresh_token')) || SCOPES.join(' ');
        state.access.add(access);
        state.may.set(access, scope);
        return json(response, 200, {
          access_token: access,
          expires_in: 3599,
          scope,
        });
      }
      return json(response, 400, { error: 'unsupported_grant_type' });
    }
    if (request.method === 'POST' && url.pathname === '/revoke') {
      const token = new URLSearchParams(await read(request)).get('token');
      state.revoked.push(token);
      state.refresh.delete(token);
      return json(response, 200, {});
    }
    if (parts[0] !== 'calendar' || parts[1] !== 'v3') return json(response, 404, {});
    const bearer = (request.headers.authorization || '').replace(/^Bearer /, '');
    if (!state.access.has(bearer)) return json(response, 401, { error: { message: 'Invalid' } });
    const route = parts.slice(2);
    if (request.method === 'GET' && route.join('/') === 'users/me/calendarList')
      return json(response, 200, { items: state.calendars });
    // A calendar itself, with the colours that were added to it: a permission of its own.
    if (route[0] === 'calendars' && route.length === 2) {
      const calendar = state.calendars.find((one) => one.id === route[1]);
      if (!calendar) return refuse(response, 404, 'Not Found');
      if (!(state.may.get(bearer) || '').split(' ').includes(COLOURS))
        return refuse(response, 403, 'Request had insufficient authentication scopes.');
      const labels = (state.labels[calendar.id] ||= []),
        whole = () => ({
          id: calendar.id,
          etag: `"labels-${labels.length}"`,
          labelProperties: { eventLabels: labels },
        });
      if (request.method === 'GET') return json(response, 200, whole());
      if (request.method === 'PATCH') {
        if (calendar.accessRole !== 'owner') return refuse(response, 403, 'Forbidden');
        const seen = request.headers['if-match'];
        if (seen && seen !== whole().etag) return refuse(response, 412, 'Precondition Failed');
        const { labelProperties } = JSON.parse(await read(request));
        // The list that is sent is the list there is from now on.
        labels.splice(
          0,
          labels.length,
          ...labelProperties.eventLabels.map((one) => ({ ...one, id: one.id || `label-${id()}` })),
        );
        return json(response, 200, whole());
      }
    }
    if (route[0] === 'calendars' && route[2] === 'events') {
      const calendarId =
        route[1] === 'primary' ? state.calendars.find((c) => c.primary).id : route[1];
      const list = (state.events[calendarId] ||= []);
      if (request.method === 'GET' && route.length === 3) {
        const from = Date.parse(url.searchParams.get('timeMin')) || -Infinity,
          to = Date.parse(url.searchParams.get('timeMax')) || Infinity;
        return json(response, 200, {
          items: reading(list).filter(
            (event) =>
              event.status !== 'cancelled' &&
              // What a test wrote down itself is always read, wherever it is.
              ((list.includes(event) && !event.moved) ||
                (timeOf(event.end) > from && timeOf(event.start) < to)),
          ),
        });
      }
      if (request.method === 'POST' && route.length === 3) {
        const body = JSON.parse(await read(request));
        if (body.id && !/^[a-v0-9]{5,1024}$/.test(body.id))
          return refuse(response, 400, 'Invalid resource id value.');
        if (list.some((event) => event.id === body.id))
          return refuse(response, 409, 'The requested identifier already exists.');
        const self = { email: calendarId, self: true };
        const event = stamp({
          organizer: self,
          creator: self,
          ...body,
          id: body.id || `ev-${id()}`,
          status: 'confirmed',
        });
        list.push(event);
        state.created.push({ calendarId, event });
        return json(response, 200, event);
      }
      if (request.method === 'GET' && route[4] === 'instances') {
        const master = list.find((one) => one.id === route[3] && one.recurrence);
        if (!master || master.status === 'cancelled') return refuse(response, 404, 'Not Found');
        const from = Date.parse(url.searchParams.get('timeMin')) || -Infinity,
          deleted = url.searchParams.get('showDeleted') === 'true';
        const own = list.filter((one) => one.recurringEventId === master.id);
        const days = [...new Set([...own, ...daysOf(master, list)])];
        return json(response, 200, {
          items: days.filter(
            (one) => timeOf(one.end) > from && (deleted || one.status !== 'cancelled'),
          ),
        });
      }
      if (request.method === 'POST' && route[4] === 'move') {
        const event = list.find((one) => one.id === route[3]),
          to = url.searchParams.get('destination');
        if (!event || !state.events[to]) return refuse(response, 404, 'Not Found');
        for (const one of list.filter(
          (one) => one === event || one.recurringEventId === event.id,
        )) {
          list.splice(list.indexOf(one), 1);
          state.events[to].push(one);
          one.organizer = { email: to, self: true };
        }
        state.moved.push({ from: calendarId, to, id: event.id });
        return json(response, 200, stamp(event));
      }
      const event = route.length === 4 && named(list, route[3]);
      if (route.length === 4 && !event) return refuse(response, 404, 'Not Found');
      if (request.method === 'GET') return json(response, 200, event);
      if (request.method === 'DELETE') {
        if (event.status === 'cancelled') return refuse(response, 410, 'Resource has been deleted');
        state.deleted.push({ ...event });
        const notify = url.searchParams.get('sendUpdates') || 'externalOnly';
        if ((event.attendees || []).some((one) => !one.self) && notify !== 'none')
          state.mails.push({ id: event.id, notify });
        stamp(event).status = 'cancelled';
        if (event.recurrence)
          for (const day of list.filter((one) => one.recurringEventId === event.id))
            stamp(day).status = 'cancelled';
        response.writeHead(204);
        return response.end();
      }
      if (request.method === 'PATCH') {
        const body = JSON.parse(await read(request)),
          seen = request.headers['if-match'];
        if (event.status === 'cancelled' && !event.recurrence)
          return refuse(response, 410, 'Resource has been deleted');
        if (seen && seen !== event.etag) return refuse(response, 412, 'Precondition Failed');
        if (state.calendars.find((one) => one.id === calendarId).accessRole === 'reader')
          return refuse(response, 403, 'You need to have writer access to this calendar.');
        if (event.organizer && !event.organizer.self)
          return refuse(response, 403, 'Shared properties can only be changed by the organizer.');
        // Colours of the user's own are only taken from someone who knows of them.
        if ('eventLabelId' in body) {
          if (url.searchParams.get('eventLabelVersion') !== '1')
            return refuse(response, 400, 'eventLabelVersion is required.');
          if (
            body.eventLabelId &&
            !state.labels[calendarId]?.some((one) => one.id === body.eventLabelId)
          )
            return refuse(response, 400, 'Unknown label.');
        }
        const next = merge(structuredClone(event), body);
        if ('colorId' in body && !('eventLabelId' in body)) delete next.eventLabelId;
        for (const point of [next.start, next.end])
          if (!point || !point.date === !point.dateTime)
            return refuse(response, 400, 'Invalid start time.');
        const at = (point) => Date.parse(point.dateTime || point.date);
        if (at(next.end) <= at(next.start))
          return refuse(response, 400, 'The specified time range is empty.');
        Object.assign(event, stamp(next));
        for (const key of Object.keys(event)) if (!(key in next)) delete event[key];
        // Its days take on a new name, but for those that were given one of their own.
        if (event.recurrence && body.summary)
          for (const day of list)
            if (day.recurringEventId === event.id && !day.own) stamp(day).summary = body.summary;
        if (event.recurringEventId && body.summary) event.own = true;
        const notify = url.searchParams.get('sendUpdates') || 'externalOnly';
        const guests = (event.attendees || []).filter((one) => !one.self);
        if (guests.length && notify !== 'none') state.mails.push({ id: event.id, notify });
        state.changed.push({ calendarId, id: event.id, body, notify });
        return json(response, 200, event);
      }
    }
    return json(response, 404, { error: { message: 'Not found' } });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    base: `http://127.0.0.1:${server.address().port}`,
    state,
    /** A change made in Google Calendar itself, by the user or by somebody else. */
    change: (calendarId, eventId, change) =>
      stamp(
        merge(
          events[calendarId].find((event) => event.id === eventId),
          change,
        ),
      ),
    env: {
      ARCHIVE_GOOGLE_CLIENT_ID: CLIENT_ID,
      ARCHIVE_GOOGLE_CLIENT_SECRET: CLIENT_SECRET,
      ARCHIVE_GOOGLE_BASE: `http://127.0.0.1:${server.address().port}`,
    },
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

module.exports = { startFakeGoogle, SCOPES, COLOURS, CLIENT_ID };

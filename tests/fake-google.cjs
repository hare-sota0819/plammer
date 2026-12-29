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
    changed: [],
    mails: [],
    down: false,
    grants: [],
    // Set to grant fewer permissions than asked, as a user can on Google's consent page.
    granted: SCOPES.join(' '),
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
      state.codes.set(code, { challenge: query.get('code_challenge'), redirect });
      response.writeHead(302, {
        Location: `${redirect}?${new URLSearchParams({ code, state: query.get('state'), scope: state.granted })}`,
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
        return json(response, 200, {
          access_token: access,
          refresh_token: refresh,
          expires_in: 3599,
          scope: state.granted,
          token_type: 'Bearer',
        });
      }
      if (form.get('grant_type') === 'refresh_token') {
        if (!state.refresh.has(form.get('refresh_token')))
          return json(response, 400, { error: 'invalid_grant' });
        const access = `a-${id()}`;
        state.access.add(access);
        return json(response, 200, {
          access_token: access,
          expires_in: 3599,
          scope: state.granted,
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
    if (route[0] === 'calendars' && route[2] === 'events') {
      const calendarId =
        route[1] === 'primary' ? state.calendars.find((c) => c.primary).id : route[1];
      const list = (state.events[calendarId] ||= []);
      if (request.method === 'GET' && route.length === 3)
        return json(response, 200, {
          items: list.filter((event) => !event.recurrence && event.status !== 'cancelled'),
        });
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
      const event = route.length === 4 && list.find((one) => one.id === route[3]);
      if (route.length === 4 && !event) return refuse(response, 404, 'Not Found');
      if (request.method === 'GET') return json(response, 200, event);
      if (request.method === 'DELETE') {
        if (event.status === 'cancelled') return refuse(response, 410, 'Resource has been deleted');
        state.deleted.push({ ...event });
        stamp(event).status = 'cancelled';
        response.writeHead(204);
        return response.end();
      }
      if (request.method === 'PATCH') {
        const body = JSON.parse(await read(request)),
          seen = request.headers['if-match'];
        if (seen && seen !== event.etag) return refuse(response, 412, 'Precondition Failed');
        if (state.calendars.find((one) => one.id === calendarId).accessRole === 'reader')
          return refuse(response, 403, 'You need to have writer access to this calendar.');
        if (event.organizer && !event.organizer.self)
          return refuse(response, 403, 'Shared properties can only be changed by the organizer.');
        const next = merge(structuredClone(event), body);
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

module.exports = { startFakeGoogle, SCOPES, CLIENT_ID };

// Making, changing and deleting Google events. Nothing is ever written that was not answered for:
// which days of a repeating event, and whether its guests are told. The methods are part of
// GoogleCalendar (google.cjs), which signs in, reads and keeps the copies of plans.
const { randomUUID } = require('node:crypto');
const {
  cleanRepeat,
  sameRepeat,
  shiftRepeat,
  shift,
  between,
  toRRule,
  fromRRule,
} = require('./repeat.mjs');
const { cleanEvent, dayOf, moment, minuteOf } = require('./events.cjs');

const { heldBy, eventOf, colourBody } = require('./google-read.cjs');
// How long a deleted event waits before Google is told, so that it can be taken back.
const GRACE = 8000;
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
/** The same thing at the same time, whatever else about it has changed. */
const alike = (a, b) =>
  !!a &&
  !!b &&
  a.title === b.title &&
  a.allDay === b.allDay &&
  a.start === b.start &&
  a.end === b.end;
/** What else is written about an event, and whether it is the same. */
const sameWords = (a, b) =>
  a.place === b.place && a.notes === b.notes && a.alert === b.alert && a.ownColor === b.ownColor;
const endOf = (day) => moment(shift(day, 1)) - 1000;
const path = (...parts) => parts.map(encodeURIComponent).join('/');
/** Google's word for how long ahead it reminds; its own setting for the calendar when unsaid. */
const remindersOf = (alert) =>
  alert === null
    ? { useDefault: true }
    : { useDefault: false, overrides: alert < 0 ? [] : [{ method: 'popup', minutes: alert }] };
const instantOf = (point) =>
  point.dateTime ? Date.parse(point.dateTime) : new Date(`${point.date}T00:00:00`).getTime();
const originalDay = (item) => dayOf(instantOf(item.originalStartTime || item.start));

const googleEvents = {
  /** The start and end as Google takes them. A series is told the time zone it goes by. */
  points(event, timeZone) {
    const point = (time, day) =>
      event.allDay
        ? { date: day }
        : { dateTime: new Date(time).toISOString(), ...(timeZone ? { timeZone } : {}) };
    return {
      start: point(event.start, dayOf(event.start)),
      // Google's last day is the one after.
      end: point(event.end, dayOf(event.end)),
    };
  },
  /** An event as it is asked for, in the shape events have here: moments, whole days as midnights. */
  asked(input, now) {
    const old = now && {
      ...now,
      // Its calendar's colour is none of its own.
      color: now.ownColor,
      startAt: now.start,
      endAt: now.end,
      startDay: dayOf(now.start),
      endDay: dayOf(now.end - 1),
    };
    const { startAt, endAt, color, ...rest } = cleanEvent(input, old || {});
    return {
      ...now,
      ...rest,
      start: startAt,
      end: endAt,
      ownColor: color,
      color: color || now?.calendarColor || '',
    };
  },
  calendarFor(id) {
    const calendar = this.state.calendars.find((one) => (id ? one.id === id : one.primary));
    if (!calendar) throw new Error('일정을 넣을 캘린더를 찾을 수 없어요.');
    if (!calendar.writable) throw new Error('이 캘린더에는 일정을 넣을 수 없어요.');
    return calendar;
  },
  /**
   * Makes an event. `skips` are the days a repeating one leaves out. Resolves to { event }; one
   * that repeats is read again to show its days.
   */
  async createEvent(input, { skips = [] } = {}) {
    const calendar = this.calendarFor(input.calendarId),
      event = this.asked(input),
      body = {
        // Named here: asked twice because the first answer got lost, Google still makes one.
        id: `ev${randomUUID().replaceAll('-', '')}`,
        summary: event.title,
        ...this.points(event, event.repeat && !event.allDay ? zone() : ''),
        ...(event.place ? { location: event.place } : {}),
        ...(event.notes ? { description: event.notes } : {}),
        ...(event.alert === null ? {} : { reminders: remindersOf(event.alert) }),
        ...(event.ownColor ? colourBody(event.ownColor) : {}),
        ...(event.repeat ? { recurrence: this.lines(event, event.repeat, skips) } : {}),
      };
    const made = await this.dress(
      calendar,
      await this.told(() =>
        this.api(`/calendars/${path(calendar.id, 'events')}`, {
          method: 'POST',
          query: { sendUpdates: 'none' },
          body,
        }),
      ),
    );
    if (made.recurrence) {
      this.rules.set(made.id, event.repeat);
      return { event: { ...eventOf(made, calendar), repeats: true }, repeats: true };
    }
    return { event: this.put(made, calendar) };
  },
  /**
   * Gives an event the very colour that was chosen for it, where that is none of Google's eleven
   * and the user allowed colours to be added to the calendar. Its nearest one it has already, so
   * whatever goes wrong here, the event is there and near enough. Resolves to the event as it is.
   */
  async dress(calendar, item) {
    const { plammerColor: hex, plammerLabel } = item?.extendedProperties?.private || {};
    if (!hex || plammerLabel || !this.state.colours || !calendar.mine) return item;
    try {
      const label = await this.labelFor(calendar, hex);
      if (!label) return item;
      return await this.api(`/calendars/${path(calendar.id, 'events', item.id)}`, {
        method: 'PATCH',
        query: { sendUpdates: 'none', eventLabelVersion: '1' },
        body: {
          eventLabelId: label,
          extendedProperties: { private: { plammerLabel: label } },
        },
      });
    } catch (error) {
      if (error.status === 403) this.losesColours();
      return item;
    }
  },
  /** The label of a colour in a calendar, made there the first time it is asked for. */
  async labelFor(calendar, hex) {
    const where = `/calendars/${path(calendar.id)}`;
    for (let round = 0; ; round++) {
      const whole = await this.api(where),
        labels = whole.labelProperties?.eventLabels || [],
        named = (all) => all.find((one) => one.backgroundColor?.toLowerCase() === hex)?.id;
      if (named(labels)) return named(labels);
      if (labels.length >= 200) return '';
      try {
        // The list goes over whole: those that are there stay as they are.
        const next = await this.api(where, {
          method: 'PATCH',
          tag: whole.etag,
          body: { labelProperties: { eventLabels: [...labels, { backgroundColor: hex }] } },
        });
        return named(next.labelProperties?.eventLabels || []) || '';
      } catch (error) {
        // Changed by someone else in between: read again, once.
        if (error.status !== 412 || round) throw error;
      }
    }
  },
  /** Every event that was given a colour of the user's own before Google could show it. */
  async dressAll() {
    const seen = new Set();
    for (const { item, calendar } of [...this.raw.values()]) {
      const name = item.recurringEventId || item.id;
      if (seen.has(name) || seen.size >= 100) continue;
      if (!item.extendedProperties?.private?.plammerColor || heldBy(item, calendar)) continue;
      seen.add(name);
      const whole = item.recurringEventId
        ? await this.master({ item, calendar }).catch(() => null)
        : item;
      if (whole) await this.dress(calendar, whole);
    }
  },
  /** The lines that say how it repeats and which days it leaves out. */
  lines(event, rule, skips = []) {
    const start = dayOf(event.start),
      stamp = (time) => new Date(time).toISOString().replace(/[-:]|\.\d+/g, '');
    return [
      toRRule(rule, start, { allDay: event.allDay, endOf }),
      ...skips.map((day) =>
        event.allDay
          ? `EXDATE;VALUE=DATE:${day.replaceAll('-', '')}`
          : `EXDATE:${stamp(moment(day, minuteOf(event.start)))}`,
      ),
    ];
  },
  /** The rule a repeating event goes by, to show and to change; undefined where it cannot be said here. */
  async ruleOf(id) {
    const known = this.raw.get(String(id || '')),
      name = known?.item.recurringEventId;
    if (!name) return null;
    if (!this.rules.has(name)) {
      const master = await this.master(known);
      this.rules.set(
        name,
        fromRRule(master.recurrence, dayOf(instantOf(master.start)), { dayOf }) || undefined,
      );
    }
    return this.rules.get(name);
  },
  master({ item, calendar }) {
    return this.api(`/calendars/${path(calendar.id, 'events', item.recurringEventId)}`);
  },
  /** Runs a change, and says in the app's own words when Google is out of reach or refuses. */
  async told(work) {
    try {
      return await work();
    } catch (error) {
      if (error.offline)
        error.message =
          'Google에 연결하지 못해서 바꾸지 않았어요. 인터넷을 확인하고 다시 해 주세요.';
      else if (error.status === 403)
        error.message = 'Google 캘린더가 이 일정은 고치지 못하게 막아 두었어요.';
      throw error;
    }
  },
  /** The event that is to be changed or deleted, once it is known to be the user's to change. */
  mine(id) {
    const known = this.raw.get(String(id || ''));
    if (!known) throw new Error('일정을 찾을 수 없어요. 캘린더를 다시 동기화해 주세요.');
    if (heldBy(known.item, known.calendar))
      throw new Error('여기서는 보기만 할 수 있는 일정이에요.');
    return known;
  },

  /**
   * Changes an event in Google Calendar. Resolves to what became of it:
   *   { event, before }  written; `before` is how it was, to go back to
   *   { event, repeats } written on a series; its days are to be read again
   *   { ask }            'repeat' or 'guests': something only the user can say was left out
   *   { changed }        it was changed in Google meanwhile, and is now this
   *   { gone }           it is no longer there
   * @param {object} change id; title, allDay, start and end (milliseconds, or YYYY-MM-DD with the
   *   last day named, for whole days), place, notes, alert, color, repeat: what is to be different;
   *   was: the event as it was shown; scope: 'one', 'after' or 'all'; notify: whether Google mails
   *   the guests; over: write over a newer version
   */
  async editEvent(change) {
    const { id, was, scope, notify, over = false } = change,
      known = this.mine(id),
      { calendar } = known,
      now = eventOf(known.item, calendar);
    const wanted = this.asked(change, now),
      rule = change.repeat !== undefined && !now.repeats ? wanted.repeat : null;
    const ruled = change.repeat !== undefined && now.repeats;
    if (now.repeats && !(ruled ? ['after', 'all'] : ['one', 'after', 'all']).includes(scope))
      return { ask: 'repeat' };
    if (now.guests.length && typeof notify !== 'boolean') return { ask: 'guests' };
    const query = { sendUpdates: notify ? 'all' : 'none' };
    try {
      if (now.repeats && scope !== 'one')
        return await this.told(() =>
          this.editSeries(known, now, wanted, {
            scope,
            query,
            repeat: ruled ? cleanRepeat(change.repeat, dayOf(wanted.start)) : undefined,
          }),
        );
      return await this.told(() =>
        this.editOne(known, now, wanted, {
          seen: was && typeof was === 'object' ? was : now,
          query,
          over,
          rule,
        }),
      );
    } catch (error) {
      if (error.status !== 404 && error.status !== 410) throw error;
      this.drop(id);
      return { gone: true };
    }
  },
  async editOne({ item, calendar }, now, wanted, { seen, query, over, rule }) {
    const where = `/calendars/${path(calendar.id, 'events', item.id)}`,
      body = this.patchOf(item, now, wanted);
    if (rule) {
      // From one day to a series: the time zone it goes by is said along with it.
      Object.assign(body, this.points(wanted, wanted.allDay ? '' : zone()));
      body.recurrence = this.lines(wanted, rule);
    }
    let tag = seen.tag || now.tag;
    if (over) tag = (await this.api(where)).etag;
    for (let round = 0; ; round++) {
      try {
        const answer = await this.dress(
          calendar,
          await this.api(where, { method: 'PATCH', query, tag, body }),
        );
        if (answer.recurrence) {
          this.drop(now.id);
          this.rules.set(answer.id, rule);
          return {
            event: { ...eventOf(answer, calendar), repeats: true },
            before: now,
            repeats: true,
          };
        }
        return { event: this.put(answer, calendar), before: now };
      } catch (error) {
        if (error.status !== 412) throw error;
        const fresh = await this.api(where),
          event = this.put(fresh, calendar);
        if (!event) return { gone: true };
        // An answer that never arrived: it had been written after all.
        if (alike(event, wanted) && sameWords(event, wanted)) return { event, before: now };
        // Something else about it changed, a guest's answer say: the user saw what matters.
        if (round > 1 || !(over || alike(event, seen))) return { changed: event };
        tag = fresh.etag;
      }
    }
  },
  /** Only what is different, so that everything else about the event stays as Google has it. */
  patchOf(item, now, wanted) {
    const body = {};
    if (wanted.title !== now.title) body.summary = wanted.title;
    if (wanted.place !== now.place) body.location = wanted.place || null;
    if (wanted.notes !== now.notes) body.description = wanted.notes || null;
    if (wanted.alert !== now.alert) body.reminders = remindersOf(wanted.alert);
    if (wanted.ownColor !== now.ownColor)
      Object.assign(body, colourBody(wanted.ownColor, item.extendedProperties?.private));
    if (!alike({ ...wanted, title: '' }, { ...now, title: '' })) {
      const point = (time, old) =>
        wanted.allDay
          ? { date: dayOf(time), ...(now.allDay ? {} : { dateTime: null, timeZone: null }) }
          : {
              dateTime: new Date(time).toISOString(),
              // Google asks for it on a day of a repeating event.
              ...(old?.timeZone ? { timeZone: old.timeZone } : {}),
              ...(now.allDay ? { date: null } : {}),
            };
      body.start = point(wanted.start, item.start);
      body.end = point(wanted.end, item.end);
    }
    return body;
  },

  /** Every day of a series Google knows of from a moment on, the ones taken out too. */
  async daysOfSeries(where, from) {
    const items = [];
    let page = '';
    for (let round = 0; round < 5; round++) {
      const answer = await this.api(`${where}/instances`, {
        query: {
          showDeleted: 'true',
          maxResults: '2500',
          ...(from ? { timeMin: new Date(from).toISOString() } : {}),
          ...(page ? { pageToken: page } : {}),
        },
      });
      items.push(...(answer.items || []));
      page = answer.nextPageToken || '';
      if (!page) break;
    }
    return items;
  },
  /** Whether a day of a series was given another time than the series has it at. */
  strays: (item) =>
    !!item.originalStartTime && instantOf(item.originalStartTime) !== instantOf(item.start),
  /**
   * Changes a series: all of it, or from one day on, which ends the old series the day before and
   * begins another. Days that had been taken out stay out, and with all of them changed a day that
   * had been given its own time keeps it.
   */
  async editSeries(known, now, wanted, { scope, query, repeat }) {
    const { item, calendar } = known,
      events = `/calendars/${path(calendar.id, 'events')}`,
      where = `${events}/${path(item.recurringEventId)}`,
      master = await this.api(where),
      day = originalDay(item),
      first = dayOf(instantOf(master.start)),
      all = scope === 'all' || day <= first;
    const moved = !alike({ ...wanted, title: '' }, { ...now, title: '' }),
      by = between(dayOf(now.start), dayOf(wanted.start)),
      old = fromRRule(master.recurrence, first, { dayOf });
    if (!old && by && repeat === undefined)
      throw new Error('이 반복 일정의 요일은 Google 캘린더에서 바꿔 주세요.');
    const words = this.patchOf(master, now, { ...wanted, ...pickTimes(now) });
    // Nothing about when it is changes: one line on the event they all come from.
    if (all && !moved && repeat === undefined) {
      const event = await this.dress(
        calendar,
        await this.api(where, { method: 'PATCH', query, body: words }),
      );
      return { event: { ...now, ...wanted, tag: event.etag }, before: now, repeats: true };
    }
    // The first day of the series it is now to be, at the new time.
    const start = all ? shift(first, by) : dayOf(wanted.start),
      length = wanted.end - wanted.start,
      opening = wanted.allDay
        ? { start: moment(start), end: moment(shift(start, Math.round(length / 86400000))) }
        : { start: moment(start, minuteOf(wanted.start)), end: 0 };
    if (!wanted.allDay) opening.end = opening.start + length;
    const shape = { ...wanted, ...opening },
      timeZone = wanted.allDay ? '' : master.start.timeZone || zone();
    const changedRule = repeat !== undefined && !sameRepeat(repeat, old);
    const next = changedRule
      ? repeat && cleanRepeat(repeat, start)
      : old && cleanRepeat(shiftRepeat(old, by), start);
    const before = await this.daysOfSeries(
      where,
      all ? 0 : instantOf(item.originalStartTime || item.start),
    );
    const taken = before
        .filter((one) => one.status === 'cancelled')
        .map((one) => shift(originalDay(one), by)),
      own = before
        .filter((one) => one.status !== 'cancelled' && this.strays(one))
        .map((one) => ({ id: one.id, day: shift(originalDay(one), by) }));
    // A rule that cannot be said here goes on as it is written, without the days it had left out.
    const rules = next
      ? this.lines(shape, next, changedRule ? [] : taken)
      : changedRule
        ? null
        : (master.recurrence || []).filter((line) => line.startsWith('RRULE'));
    const points = this.points(shape, timeZone);
    let id = item.recurringEventId,
      written;
    if (all) {
      const clear = master.start.date
        ? wanted.allDay
          ? {}
          : { date: null }
        : wanted.allDay
          ? { dateTime: null, timeZone: null }
          : {};
      written = await this.api(where, {
        method: 'PATCH',
        query,
        body: {
          ...words,
          start: { ...points.start, ...clear },
          end: { ...points.end, ...clear },
          recurrence: rules,
        },
      });
    } else {
      const {
        summary,
        description,
        location,
        colorId,
        attendees,
        reminders,
        visibility,
        transparency,
        guestsCanModify,
        guestsCanInviteOthers,
        guestsCanSeeOtherGuests,
        extendedProperties,
      } = master;
      const { plammerColor, plammerColorId } = extendedProperties?.private || {},
        recoloured = words.colorId !== undefined;
      const made = await this.api(events, {
        method: 'POST',
        query,
        body: dropEmpty({
          id: `ev${randomUUID().replaceAll('-', '')}`,
          summary,
          description,
          location,
          colorId,
          attendees,
          reminders,
          visibility,
          transparency,
          guestsCanModify,
          guestsCanInviteOthers,
          guestsCanSeeOtherGuests,
          ...words,
          // What was noted of its colour goes along, or what is now said of it.
          extendedProperties: {
            private: dropEmpty(
              words.extendedProperties?.private ||
                (recoloured ? {} : { plammerColor, plammerColorId }),
            ),
          },
          ...points,
          ...(rules ? { recurrence: await this.countedOff(rules, where, day) } : {}),
        }),
      });
      id = made.id;
      written = made;
      try {
        await this.endSeries(master, where, day, { sendUpdates: 'none' });
      } catch (error) {
        // Better the old series whole than two of it.
        await this.api(`${events}/${path(id)}`, {
          method: 'DELETE',
          query: { sendUpdates: 'none' },
        }).catch(() => {});
        throw error;
      }
    }
    if (!changedRule && rules)
      await this.settleSeries(`${events}/${path(id)}`, events, taken, all ? own : []);
    await this.dress(calendar, written);
    this.rules.set(id, next || undefined);
    return {
      event: {
        ...now,
        ...wanted,
        id: now.id,
        // Cut in two, the days from here on are another event's.
        key: all ? now.key : `google:${calendar.id}:${id}`,
      },
      before: now,
      repeats: true,
      ...(all ? {} : { from: moment(day) }),
    };
  },
  /** A series that ends after so many times has fewer left once it is cut in two. */
  async countedOff(rules, where, day) {
    const count = Number(/COUNT=(\d+)/.exec(rules[0])?.[1]);
    if (!count) return rules;
    const past = (await this.daysOfSeries(where)).filter((one) => originalDay(one) < day).length;
    return rules.map((line) => line.replace(/COUNT=\d+/, `COUNT=${Math.max(1, count - past)}`));
  },
  /**
   * After a series was given another time: the days that had been taken out are taken out again
   * where they came back, and a day that keeps a time of its own does not get a second one.
   */
  async settleSeries(where, events, taken, own) {
    if (!taken.length && !own.length) return;
    const now = await this.daysOfSeries(where),
      there = new Set(now.filter((one) => one.status !== 'cancelled').map((one) => one.id));
    for (const one of now) {
      if (one.status === 'cancelled') continue;
      const day = originalDay(one);
      if (
        taken.includes(day) ||
        own.some((kept) => kept.day === day && kept.id !== one.id && there.has(kept.id))
      )
        await this.api(`${events}/${path(one.id)}`, {
          method: 'DELETE',
          query: { sendUpdates: 'none' },
        });
    }
  },
  /** Ends a series the day before one of its days. */
  async endSeries(master, where, day, query) {
    const allDay = !!master.start.date,
      until = shift(day, -1),
      stop = allDay
        ? until.replaceAll('-', '')
        : new Date(endOf(until)).toISOString().replace(/[-:]|\.\d+/g, '');
    const recurrence = master.recurrence.map((line) =>
      line.startsWith('RRULE')
        ? `${line
            .split(';')
            .filter((part) => !/^(UNTIL|COUNT)=/.test(part))
            .join(';')};UNTIL=${stop}`
        : line,
    );
    this.rules.delete(master.id);
    return this.api(where, { method: 'PATCH', query, body: { recurrence } });
  },

  /**
   * Deletes an event: it is gone here at once and in Google some seconds later, so that it can be
   * taken back until then ({ held }). Asks what editEvent asks.
   */
  deleteEvent({ id, scope, notify }) {
    const known = this.mine(id),
      now = eventOf(known.item, known.calendar);
    if (now.repeats && !['one', 'after', 'all'].includes(scope)) return { ask: 'repeat' };
    if (now.guests.length && typeof notify !== 'boolean') return { ask: 'guests' };
    const order = {
      held: randomUUID(),
      at: Date.now(),
      calendarId: known.calendar.id,
      id: known.item.id,
      series: known.item.recurringEventId || '',
      day: originalDay(known.item),
      start: now.start,
      scope: now.repeats ? scope : 'one',
      notify: !!notify,
    };
    this.setOrders([...this.orders(), order]);
    const timer = setTimeout(() => void this.carryOut(order.held).catch(() => {}), GRACE);
    timer.unref?.();
    this.onChange();
    return { held: order.held, title: now.title };
  },
  /** Deletions that are still to be told to Google. */
  orders() {
    return this.owed().events || [];
  },
  setOrders(events) {
    this.store.setSetting('googleOwed', { ...this.owed(), events: events.slice(-200) });
  },
  /** Takes a deletion back while Google has not heard of it. */
  keepEvent(held) {
    if (!this.orders().some((order) => order.held === held))
      throw new Error(
        '이미 Google 캘린더에서 지웠어요. Google 캘린더의 휴지통에서 되살릴 수 있어요.',
      );
    this.setOrders(this.orders().filter((order) => order.held !== held));
    this.onChange();
  },
  /** Whether an event is about to be deleted: it is not shown any more. */
  going(event) {
    return this.orders().some((order) => {
      if (event.calendarId !== order.calendarId) return false;
      const item = this.raw.get(event.id)?.item;
      if (order.scope === 'one') return item?.id === order.id;
      return (
        !!order.series &&
        item?.recurringEventId === order.series &&
        (order.scope === 'all' || originalDay(item) >= order.day)
      );
    });
  },
  /** Tells Google of a deletion, now. */
  async carryOut(held) {
    const order = this.orders().find((one) => one.held === held);
    if (!order) return;
    const events = `/calendars/${path(order.calendarId, 'events')}`,
      query = { sendUpdates: order.notify ? 'all' : 'none' },
      drop = (id) => this.api(`${events}/${path(id)}`, { method: 'DELETE', query });
    try {
      if (order.scope === 'one') await drop(order.id);
      else if (order.scope === 'all') await drop(order.series);
      else {
        const where = `${events}/${path(order.series)}`,
          master = await this.api(where);
        if (order.day <= dayOf(instantOf(master.start))) await drop(order.series);
        else await this.endSeries(master, where, order.day, query);
      }
    } catch (error) {
      // Out of reach it is told later, on the next sync; gone already it is done.
      if (error.offline) return;
      if (error.status !== 404 && error.status !== 410) {
        this.setOrders(this.orders().filter((one) => one.held !== held));
        this.state.error = `일정을 지우지 못했어요. ${error.message}`;
        this.onChange();
        throw error;
      }
    }
    for (const event of this.state.events) if (this.going(event)) this.drop(event.id);
    this.setOrders(this.orders().filter((one) => one.held !== held));
    this.onChange();
  },
  /** Tells Google of every deletion that waits, as when the app is closing. */
  async flush() {
    for (const { held, calendarId } of this.orders())
      if (this.holds(calendarId)) await this.carryOut(held).catch(() => {});
  },

  /** Puts an event into another of the account's calendars: the whole of it, where it repeats. */
  async moveEvent(id, calendarId) {
    const known = this.mine(id),
      target = this.calendarFor(calendarId),
      name = known.item.recurringEventId || known.item.id;
    const item = await this.told(() =>
      this.api(`/calendars/${path(known.calendar.id, 'events', name, 'move')}`, {
        method: 'POST',
        query: { destination: target.id, sendUpdates: 'none' },
      }),
    );
    this.drop(id);
    return known.item.recurringEventId
      ? { event: { ...eventOf(item, target), repeats: true }, repeats: true }
      : { event: this.put(item, target) };
  },
  /** An event as the app's own form has it, with its rule and the days left out: for taking it elsewhere. */
  async wholeOf(id) {
    const known = this.mine(id),
      now = eventOf(known.item, known.calendar);
    if (now.notesHeld) throw new Error('메모에 꾸밈이 있는 일정은 Google 캘린더에서 옮겨 주세요.');
    const words = {
      title: now.title,
      place: now.place,
      notes: now.notes,
      alert: now.alert,
      allDay: now.allDay,
      color: now.ownColor,
    };
    const times = (event) =>
      event.allDay
        ? { start: dayOf(event.start), end: dayOf(event.end - 1) }
        : { start: event.start, end: event.end };
    if (!now.repeats) return { ...words, ...times(now), repeat: null, skips: [] };
    const master = await this.master(known),
      first = eventOf(master, known.calendar),
      repeat = await this.ruleOf(id);
    if (!repeat) throw new Error('이 반복 일정은 Google 캘린더에서 옮겨 주세요.');
    const days = await this.daysOfSeries(
      `/calendars/${path(known.calendar.id, 'events', master.id)}`,
    );
    return {
      ...words,
      title: first.title,
      ...times(first),
      repeat,
      skips: days.filter((one) => one.status === 'cancelled').map(originalDay),
    };
  },
};
const pickTimes = ({ allDay, start, end }) => ({ allDay, start, end });
const dropEmpty = (body) =>
  Object.fromEntries(
    Object.entries(body).filter(([, value]) => value !== undefined && value !== null),
  );
module.exports = { googleEvents, GRACE };

// Several Google accounts, a school's beside one's own, as if they were one: each is signed in,
// read and written by a GoogleCalendar of its own (google.cjs), and this one passes everything on
// to the account it concerns. The first keeps the file and the place it always had.
const fs = require('node:fs');
const { GoogleCalendar } = require('./google.cjs');

const MOST = 5;

class GoogleAccounts {
  constructor(store, options) {
    this.store = store;
    this.options = options;
    this.accounts = [1];
    try {
      for (const name of fs.readdirSync(options.userData)) {
        const slot = Number(/^google-token-(\d+)\.bin$/.exec(name)?.[1]);
        if (slot > 1 && slot <= 99) this.accounts.push(slot);
      }
    } catch {
      /* a data folder that is not there yet has no accounts in it */
    }
    this.accounts = this.accounts.sort((a, b) => a - b).map((slot) => this.make(slot));
    // The first may have been signed out of while another stayed.
    if (this.accounts.length > 1 && !this.first.state.connected) this.accounts.shift();
  }
  make(slot) {
    const account = new GoogleCalendar(this.store, {
      ...this.options,
      slot,
      holds: (calendarId) => this.holder(calendarId) === account,
    });
    return account;
  }
  get first() {
    return this.accounts[0];
  }
  /** The account a calendar is in. 'primary' is the first one's own, as it was with one account. */
  holder(calendarId) {
    return (
      this.accounts.find((account) =>
        account.state.calendars.some((calendar) => calendar.id === calendarId && calendar.writable),
      ) ||
      this.accounts.find((account) =>
        account.state.calendars.some((calendar) => calendar.id === calendarId),
      ) ||
      this.first
    );
  }
  /** The account an event was read from. */
  of(id) {
    return this.accounts.find((account) => account.raw.has(String(id || ''))) || this.first;
  }
  /** One state for them all, as the interface reads it. */
  publicState() {
    const states = this.accounts.map((account) => account.publicState()),
      on = states.filter((state) => state.connected),
      [first] = states;
    if (states.length === 1)
      return {
        ...first,
        accounts: this.list(),
        calendars: first.calendars.map((calendar) => ({
          ...calendar,
          own: calendar.primary,
          slot: this.first.slot,
          exact: first.colours && calendar.mine,
        })),
      };
    const seen = new Set(),
      ranges = on.map((state) => state.range).filter(Boolean);
    const once = (items) => items.filter((item) => !seen.has(item.id) && seen.add(item.id));
    return {
      ...first,
      connected: on.length > 0,
      account: on.map((state) => state.account).join(', '),
      accounts: this.list(),
      // A calendar two accounts share is there once.
      calendars: once(
        this.accounts.flatMap((account) =>
          account.state.calendars.map((calendar) => ({
            ...calendar,
            // Only the first account's own calendar is the one meant when none is named.
            primary: calendar.primary && account === this.first,
            own: calendar.primary,
            slot: account.slot,
            exact: account.state.colours && calendar.mine,
          })),
        ),
      ),
      events: once(on.flatMap((state) => state.events)),
      range:
        ranges.length === on.length && ranges.length
          ? {
              start: Math.max(...ranges.map((range) => range.start)),
              end: Math.min(...ranges.map((range) => range.end)),
            }
          : null,
      lastSync: on.every((state) => state.lastSync)
        ? Math.min(...on.map((state) => state.lastSync))
        : null,
      error: states.find((state) => state.error)?.error || null,
      busy: states.some((state) => state.busy),
      waiting: states.some((state) => state.waiting),
    };
  }
  list() {
    return this.accounts
      .filter((account) => account.state.connected)
      .map((account) => ({
        slot: account.slot,
        account: account.state.account,
        error: account.state.error,
      }));
  }
  enabled() {
    return this.accounts.some((account) => account.enabled());
  }

  /** Signs in: to the first account, or to one more. */
  async connect() {
    if (!this.first.state.connected) {
      await this.first.connect();
      return this.publicState();
    }
    if (this.accounts.length >= MOST)
      throw new Error(`Google 계정은 ${MOST}개까지 연결할 수 있어요.`);
    const slot = Math.max(...this.accounts.map((account) => account.slot)) + 1,
      account = this.make(slot);
    this.accounts.push(account);
    try {
      await account.connect();
      const same = this.accounts.find(
        (other) => other !== account && other.state.account === account.state.account,
      );
      if (same) {
        // Signed in to one that is here already: it goes on with the new sign-in.
        const token = account.readToken();
        same.writeToken({ ...token });
        same.state = { ...same.state, connected: true, colours: !!token.colours, error: null };
        same.access = null;
        throw Object.assign(new Error(`${account.state.account} 계정은 이미 연결되어 있어요.`), {
          drop: true,
        });
      }
    } catch (error) {
      account.forget();
      this.accounts = this.accounts.filter((other) => other !== account);
      this.options.onChange?.();
      throw error;
    }
    return this.publicState();
  }
  /** For the account a calendar is in: whether a colour of one's own may be the same in Google. */
  async allowColours(calendarId) {
    await this.holder(calendarId || 'primary').allowColours();
    return this.publicState();
  }
  cancel() {
    for (const account of this.accounts) account.cancel();
  }
  /** Signs out of one account, or of all. */
  async disconnect(slot) {
    const leaving = slot ? this.accounts.filter((account) => account.slot === slot) : this.accounts;
    for (const account of leaving) await account.disconnect();
    const left = this.accounts.filter((account) => account.state.connected);
    this.accounts = left.length ? left : [this.make(1)];
    return this.publicState();
  }
  setClient(client) {
    for (const account of this.accounts) account.setClient(client);
    return this.publicState();
  }
  /** Reads every account; one that cannot be reached does not keep the others from it. */
  async sync(options) {
    const results = await Promise.allSettled(
      this.accounts.filter((account) => account.enabled()).map((account) => account.sync(options)),
    );
    const failed = results.find((result) => result.status === 'rejected');
    if (failed) throw failed.reason;
    return this.publicState();
  }
  async look(range) {
    await Promise.allSettled(this.accounts.map((account) => account.look(range)));
    return this.publicState();
  }
  /** Events as they are announced: not the copies of the app's own plans. */
  upcoming() {
    return this.enabled() ? this.publicState().events.filter((event) => !event.planId) : [];
  }

  createEvent(input, options) {
    return this.holder(input.calendarId || 'primary').createEvent(input, options);
  }
  editEvent(change) {
    return this.of(change.id).editEvent(change);
  }
  deleteEvent(change) {
    return this.of(change.id).deleteEvent(change);
  }
  keepEvent(held) {
    this.first.keepEvent(held);
  }
  /** An event as it was last read. */
  event(id) {
    return this.of(id).state.events.find((event) => event.id === id) || null;
  }
  ruleOf(id) {
    return this.of(id).ruleOf(id);
  }
  wholeOf(id) {
    return this.of(id).wholeOf(id);
  }
  /** Puts an event into another calendar, of the same account or another. */
  async moveEvent(id, calendarId) {
    const from = this.of(id),
      to = this.holder(calendarId);
    if (from === to) return from.moveEvent(id, calendarId);
    // Made anew in the other account it would have lost its guests, and they their event.
    if (from.raw.get(String(id))?.attendees?.length)
      throw new Error('손님이 있는 일정은 다른 계정으로 옮길 수 없어요.');
    const whole = await from.wholeOf(id);
    const made = await to.createEvent({ ...whole, calendarId }, { skips: whole.skips });
    const { held } = from.deleteEvent({ id, scope: 'all', notify: false });
    if (held) await from.carryOut(held);
    return made;
  }
  pageOf(id) {
    return this.of(id).pageOf(id);
  }
  placeOf(id) {
    return this.of(id).placeOf(id);
  }
  flush() {
    return Promise.allSettled(this.accounts.map((account) => account.flush()));
  }
  waits() {
    return this.first.orders().length > 0;
  }

  // The copies of plans.
  owed() {
    return this.first.owed();
  }
  planHolder(plan) {
    return this.holder(plan?.googleCalendarId || this.first.planCalendar());
  }
  carryPlan(id, options) {
    return this.planHolder(this.store.plan(id)).carryPlan(id, options);
  }
  forgetPlan(plan) {
    return this.planHolder(plan).forgetPlan(plan);
  }
  async renamePlans(taskId) {
    for (const account of this.accounts) {
      const { googleError } = await account.renamePlans(taskId);
      if (googleError) return { googleError };
    }
    return {};
  }
}

module.exports = { GoogleAccounts };

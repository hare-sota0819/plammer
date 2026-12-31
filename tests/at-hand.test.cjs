// Which event the timer is ready for with nothing chosen (electron/at-hand.mjs), and when the focus
// on one counts as over although the calendar says it is still on.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Store } = require('../electron/store.cjs');
const { EARLY, isOn, letGo, atHand } = require('../electron/at-hand.mjs');

const MINUTE = 60000,
  at = (hour, minute = 0) => new Date(2026, 11, 31, hour, minute).getTime(),
  event = (title, from, to, more = {}) => ({
    key: `own:${title}`,
    title,
    start: from,
    end: to,
    ...more,
  });

test('an event is on from ten minutes before it until it is over, and never one of a whole day', () => {
  const lesson = event('수업', at(14), at(16, 30));
  assert.equal(EARLY, 10 * MINUTE);
  assert.equal(isOn(lesson, at(13, 49)), false);
  assert.equal(isOn(lesson, at(13, 50)), true);
  assert.equal(isOn(lesson, at(13, 54)), true);
  assert.equal(isOn(lesson, at(16, 29)), true);
  assert.equal(isOn(lesson, at(16, 30)), false);
  assert.equal(isOn({ ...lesson, allDay: true }, at(15)), false);
  assert.equal(isOn({ start: NaN, end: at(15) }, at(14)), false);
});

test('one that has begun comes before one about to; of two begun the later, of two ahead the sooner', () => {
  const first = event('회로이론', at(13), at(14)),
    next = event('공학수학', at(14), at(15)),
    long = event('도서관', at(9), at(18)),
    other = event('면담', at(14, 5), at(14, 30));
  // Eight minutes before the next class, the one still on is what is being sat in.
  assert.equal(atHand([first, next], at(13, 52)), first);
  assert.equal(atHand([next, first], at(13, 52)), first);
  // Once both have begun, the one that began last.
  assert.equal(atHand([long, first], at(13, 30)), first);
  assert.equal(atHand([first, next], at(14)), next);
  // Nothing on yet: the first of those about to begin.
  assert.equal(atHand([other, next], at(13, 56)), next);
  assert.equal(atHand([next], at(13, 49)), undefined);
  assert.equal(atHand([], at(14)), undefined);
});

test('focus ended before its event was lets the event go; a slip of the hand does not', () => {
  const lesson = event('수업', at(14), at(16, 30)),
    record = (endedAt, seconds = 3600) => ({ endedAt, seconds });
  // Let out ten minutes early.
  assert.equal(letGo(lesson, [record(at(16, 20))]), true);
  // Begun and ended in the minutes before it.
  assert.equal(letGo(lesson, [record(at(13, 58), 180)]), true);
  // Ended by the calendar, to the moment, or later: it is over anyway, and was not let go.
  assert.equal(letGo(lesson, [record(at(16, 30))]), false);
  assert.equal(letGo(lesson, [record(at(16, 45))]), false);
  // Another day's, or an hour before it.
  assert.equal(letGo(lesson, [record(at(13, 30))]), false);
  // Pressed and stopped at once.
  assert.equal(letGo(lesson, [record(at(14, 5), 4)]), false);
  assert.equal(letGo(lesson, []), false);
  // One let go is passed over for the next.
  const next = event('스터디', at(16, 25), at(18));
  assert.equal(
    atHand([lesson, next], at(16, 21), (one) => one === lesson),
    next,
  );
  assert.equal(
    atHand([lesson], at(16, 21), () => true),
    undefined,
  );
});

test('the records say whether an event was let go, by its subject', (t) => {
  const store = new Store(':memory:');
  t.after(() => store.close());
  const lesson = event('수업', at(14), at(16, 30)),
    again = event('수업', at(14) + 7 * 86400000, at(16, 30) + 7 * 86400000);
  assert.equal(store.eventLetGo(lesson), false);
  const subject = store.ensureSubject({ key: lesson.key, title: '수업', color: '', calendar: '' });
  assert.equal(store.eventLetGo(lesson), false);
  store.addManualSession(
    { taskId: subject.id, startedAt: at(13, 54), endedAt: at(16, 20) },
    { now: at(16, 21) },
  );
  assert.equal(store.eventLetGo(lesson), true);
  // The same class a week later is another day of it.
  assert.equal(store.eventLetGo(again), false);
});

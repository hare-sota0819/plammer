const test = require('node:test');
const assert = require('node:assert/strict');
const {
  cleanRepeat,
  daysOf,
  nextOf,
  repeatText,
  shiftRepeat,
  toRRule,
  fromRRule,
} = require('../electron/repeat.mjs');
const rule = (every, more = {}) => ({ every, interval: 1, until: '', ...more });

test('a rule falls on the days people mean by it', () => {
  assert.deepEqual(daysOf(rule('day', { interval: 3 }), '2026-12-29', '2026-12-30', '2027-01-08'), [
    '2027-01-01',
    '2027-01-04',
    '2027-01-07',
  ]);
  // Tuesday and Thursday, begun on a Thursday.
  assert.deepEqual(
    daysOf(rule('week', { days: [2, 4] }), '2026-12-31', '2026-12-01', '2027-01-08'),
    ['2026-12-31', '2027-01-05', '2027-01-07'],
  );
  // Every other week counts from the week it began in, wherever the look starts.
  const other = rule('week', { days: [1, 5], interval: 2 });
  assert.deepEqual(daysOf(other, '2027-01-04', '2027-01-10', '2027-02-06'), [
    '2027-01-18',
    '2027-01-22',
    '2027-02-01',
    '2027-02-05',
  ]);
  // The 31st leaves out the months without one; the third Tuesday stays a Tuesday.
  assert.deepEqual(daysOf(rule('month'), '2027-01-31', '2027-01-01', '2027-06-30'), [
    '2027-01-31',
    '2027-03-31',
    '2027-05-31',
  ]);
  assert.deepEqual(daysOf(rule('month', { nth: true }), '2027-01-19', '2027-02-01', '2027-04-30'), [
    '2027-02-16',
    '2027-03-16',
    '2027-04-20',
  ]);
  // The fifth Friday is "the last one".
  assert.deepEqual(daysOf(rule('month', { nth: true }), '2027-01-29', '2027-02-01', '2027-03-31'), [
    '2027-02-26',
    '2027-03-26',
  ]);
  assert.deepEqual(daysOf(rule('year'), '2028-02-29', '2028-03-01', '2036-12-31'), [
    '2032-02-29',
    '2036-02-29',
  ]);
});
test('it ends on its last day, and the first day always counts', () => {
  const weekly = rule('week', { days: [5], until: '2027-01-15' });
  assert.deepEqual(daysOf(weekly, '2027-01-06', '2027-01-01', '2027-12-31'), [
    '2027-01-06',
    '2027-01-08',
    '2027-01-15',
  ]);
  assert.equal(nextOf(weekly, '2027-01-06', '2027-01-08'), '2027-01-15');
  assert.equal(nextOf(weekly, '2027-01-06', '2027-01-15'), '');
  assert.equal(nextOf(rule('year'), '2028-02-29', '2028-02-29'), '2032-02-29');
  assert.equal(nextOf(rule('month', { interval: 6 }), '2027-01-31', '2027-01-31'), '2027-07-31');
  assert.equal(nextOf(null, '2027-01-01', '2027-01-01'), '');
});
test('it is said the way it is said aloud', () => {
  const say = (value, start = '2026-12-29', more) => repeatText(value, start, more);
  assert.equal(say(null), '반복 안 함');
  assert.equal(say(rule('day')), '매일');
  assert.equal(say(rule('day', { interval: 2 })), '2일마다');
  assert.equal(say(rule('week', { days: [2] })), '매주 화요일');
  assert.equal(say(rule('week', { days: [0, 2, 4], interval: 2 })), '2주마다 화, 목, 일');
  assert.equal(say(rule('week', { days: [1, 2, 3, 4, 5] })), '평일');
  assert.equal(say(rule('week', { days: [0, 6] })), '주말');
  assert.equal(say(rule('month')), '매월 29일');
  assert.equal(say(rule('month', { nth: true })), '매월 마지막 화요일');
  assert.equal(
    say(rule('month', { nth: true, interval: 3 }), '2027-01-19'),
    '3개월마다 셋째 화요일',
  );
  assert.equal(say(rule('year', { until: '2030-12-31' })), '매년 12월 29일 · 2030년 12월 31일까지');
});
test('nonsense is refused, and a weekly rule without days takes the day it begins on', () => {
  assert.equal(cleanRepeat(null), null);
  assert.deepEqual(cleanRepeat({ every: 'week' }, '2026-12-29'), rule('week', { days: [2] }));
  for (const bad of [
    'day',
    { every: 'hour' },
    { every: 'day', interval: 0 },
    { every: 'week', days: [7] },
    { every: 'day', until: '2027-02-30' },
  ])
    assert.throws(() => cleanRepeat(bad, '2026-12-29'), /반복/);
  assert.throws(() => cleanRepeat({ every: 'day', until: '2026-12-01' }, '2026-12-29'), /끝나는/);
  assert.deepEqual(shiftRepeat(rule('week', { days: [5, 6] }), 2).days, [0, 1]);
});
test('it goes to Google Calendar and comes back the same', () => {
  const endOf = (day) => Date.parse(`${day}T14:59:59Z`),
    dayOf = (time) => new Date(time + 9 * 3600000).toISOString().slice(0, 10);
  for (const [value, start, allDay, text] of [
    [rule('day'), '2026-12-29', false, 'RRULE:FREQ=DAILY'],
    [
      rule('week', { days: [2, 4], interval: 2, until: '2027-06-20' }),
      '2026-12-29',
      false,
      'RRULE:FREQ=WEEKLY;INTERVAL=2;WKST=SU;BYDAY=TU,TH;UNTIL=20270620T145959Z',
    ],
    [
      rule('month', { nth: true, until: '2027-12-31' }),
      '2027-01-19',
      true,
      'RRULE:FREQ=MONTHLY;BYDAY=3TU;UNTIL=20271231',
    ],
    [rule('year'), '2027-03-02', true, 'RRULE:FREQ=YEARLY'],
  ]) {
    assert.equal(toRRule(value, start, { allDay, endOf }), text);
    assert.deepEqual(fromRRule([text], start, { dayOf }), value);
  }
  // What these rules cannot say is left to Google.
  for (const other of ['RRULE:FREQ=WEEKLY;COUNT=5', 'RRULE:FREQ=MONTHLY;BYDAY=MO,TU;BYSETPOS=-1'])
    assert.equal(fromRRule([other], '2026-12-29', { dayOf }), null);
  assert.deepEqual(
    fromRRule(['EXDATE:20270105', 'RRULE:FREQ=MONTHLY;BYMONTHDAY=29'], '2026-12-29', { dayOf }),
    rule('month'),
  );
});

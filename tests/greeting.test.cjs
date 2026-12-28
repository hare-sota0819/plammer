const { test } = require('node:test');
const assert = require('node:assert/strict');

const said = ({ word, tail, line }) => `${word}${tail} ${line}`;

test('the first line asks who it is, and turns into a greeting as a name is typed', async () => {
  const { hello } = await import('../src/greeting.ts');
  const at = (typed, before = false, hour = 14) => said(hello(typed, before, hour));
  assert.equal(at(''), '당신은 누구인가요?');
  // Letters that are not a syllable yet are waited for, not greeted.
  assert.equal(at('ㅅ'), 'ㅅ… 그다음은요?');
  assert.equal(at('소'), '소님, 안녕하세요');
  assert.equal(at('소타'), '소타님, 안녕하세요');
  assert.equal(at(' @소타 '), '소타님, 안녕하세요');
  assert.equal(at('소타님'), '소타님, 안녕하세요');
  assert.equal(at('님'), '님님, 안녕하세요');
  assert.equal(at('ㅋㅋ'), 'ㅋㅋ 웃지만 말고요');
  assert.equal(at('Reader'), 'Reader님, 안녕하세요');
  // Emptied again after a name stood there.
  assert.equal(at('', true), '누구라고 하셨죠?');
});

test('the greeting goes by the hour', async () => {
  const { greeting } = await import('../src/greeting.ts');
  assert.deepEqual([4, 5, 10, 11, 16, 17, 21, 22, 0].map(greeting), [
    '아직 안 주무셨네요',
    '좋은 아침이에요',
    '좋은 아침이에요',
    '안녕하세요',
    '안녕하세요',
    '좋은 저녁이에요',
    '좋은 저녁이에요',
    '아직 안 주무셨네요',
    '아직 안 주무셨네요',
  ]);
});

test('a line is said to someone by name only while the name is short', async () => {
  const { called } = await import('../src/greeting.ts');
  assert.equal(called('소타'), '소타님, ');
  assert.equal(called('@소타님'), '소타님, ');
  assert.equal(called(''), '');
  assert.equal(called(undefined), '');
  assert.equal(called('거다이맥스 최고급 밤식빵 굽는 사람'), '');
});

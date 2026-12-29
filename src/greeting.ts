// What the first screen says back while a name is being typed. No React here, so that the tests
// can read it.

export type Hello = {
  /** The marked word, and what follows it on the first line. */
  word: string;
  tail: string;
  /** The second line. */
  line: string;
  kind: 'ask' | 'again' | 'lean' | 'greet';
};

// Consonants and vowels that are not yet a syllable: ㅅ on the way to 소.
const LOOSE = /^[ㄱ-ㅣ\s]+$/;
const LAUGH = /^[ㅋㅎ\s]{2,}$/;

/** A greeting for the time of day it is. */
export function greeting(hour: number) {
  if (hour >= 5 && hour < 11) return '좋은 아침이에요';
  if (hour >= 11 && hour < 17) return '안녕하세요';
  if (hour >= 17 && hour < 22) return '좋은 저녁이에요';
  return '아직 안 주무셨네요';
}

/** A name as it is kept: without the @ some people put before it, or spaces around it. */
export const cleanName = (typed: string) => typed.trim().replace(/^@+/, '').trim();

/** "소타님, " before a line said to them; nothing when the name would be longer than the line. */
export function called(name = '') {
  const plain = cleanName(name).replace(/(.)님$/, '$1');
  return plain && plain.length <= 10 ? `${plain}님, ` : '';
}

/**
 * `typed` is what is in the field now, `before` whether a name stood in it earlier, `hour` the
 * hour here. The marked word is always the one the typing changes, so that the line stays one line.
 */
export function hello(typed: string, before: boolean, hour: number): Hello {
  const name = cleanName(typed);
  if (!name)
    return before
      ? { word: '누구', tail: '라고', line: '하셨죠?', kind: 'again' }
      : { word: '당신', tail: '은', line: '누구인가요?', kind: 'ask' };
  if (LAUGH.test(name)) return { word: name, tail: '', line: '웃지만 말고요', kind: 'lean' };
  if (LOOSE.test(name)) return { word: name, tail: '…', line: '그다음은요?', kind: 'lean' };
  // 소타님 is already called what they are called.
  const called = name.length > 1 && name.endsWith('님') ? name.slice(0, -1).trimEnd() : name;
  return { word: called, tail: '님,', line: greeting(hour), kind: 'greet' };
}

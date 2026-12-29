// A day the way people write one down: 12/29, 12월 29일, 29일, 내일, 다음 주 금, 3일 뒤.
const DAY = 86400000,
  NAMES = '일월화수목금토';
const pad = (value: number) => String(value).padStart(2, '0');
const at = (key: string) => Date.parse(key);
const shift = (key: string, by: number) => new Date(at(key) + by * DAY).toISOString().slice(0, 10);
const weekday = (key: string) => new Date(at(key)).getUTCDay();
function make(year: number, month: number, date: number) {
  const key = `${year}-${pad(month)}-${pad(date)}`,
    time = Date.parse(key);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === key ? key : '';
}
const WORDS: Record<string, number> = {
  그저께: -2,
  그제: -2,
  어제: -1,
  오늘: 0,
  내일: 1,
  모레: 2,
  내일모레: 2,
  글피: 3,
};

/**
 * The day that is meant, as YYYY-MM-DD, or '' when it is none. Without a year it is the one that
 * is nearest ahead; a day gone by for less than two months is meant as it is written.
 */
export function readDay(text: string, today: string): string {
  const said = text
    .trim()
    .replace(/\s*\(.\)\s*$/, '')
    .replace(/\s+/g, '');
  if (!said) return '';
  if (said in WORDS) return shift(today, WORDS[said]);
  const away = /^\+?(\d{1,3})(일|주|주일)(뒤|후)$/.exec(said);
  if (away) return shift(today, Number(away[1]) * (away[2] === '일' ? 1 : 7));
  const plus = /^\+(\d{1,3})$/.exec(said);
  if (plus) return shift(today, Number(plus[1]));
  // 금, 금요일, 이번 주 금요일, 다음 주, 다음 주 수
  const week = /^(이번주|다음주|다다음주)?(?:([일월화수목금토])(?:요일)?)?$/.exec(said);
  if (week && (week[1] || week[2])) {
    const name = week[2] ? NAMES.indexOf(week[2]) : -1;
    if (!week[1]) return shift(today, (name - weekday(today) + 7) % 7);
    // The week is Monday's to Sunday's when it is spoken of.
    const monday = shift(today, -((weekday(today) + 6) % 7)),
      ahead = { 이번주: 0, 다음주: 7, 다다음주: 14 }[week[1]]!;
    return shift(monday, ahead + (name < 0 ? 0 : (name + 6) % 7));
  }
  const full =
    /^(\d{4})[-./년](\d{1,2})[-./월](\d{1,2})일?\.?$/.exec(said) ||
    /^(\d{4})(\d{2})(\d{2})$/.exec(said) ||
    /^(\d{2})(\d{2})(\d{2})$/.exec(said);
  if (full) {
    const year = Number(full[1]);
    return make(year < 100 ? 2000 + year : year, Number(full[2]), Number(full[3]));
  }
  const near = (month: number, date: number) => {
    const year = Number(today.slice(0, 4)),
      key = make(year, month, date);
    return key && at(key) >= at(today) - 60 * DAY ? key : make(year + 1, month, date) || key;
  };
  const some =
    /^(\d{1,2})[-./월](\d{1,2})일?\.?$/.exec(said) || /^(\d{1,2})(\d{2})$/.exec(said) || null;
  if (some) return near(Number(some[1]), Number(some[2]));
  const date = /^(\d{1,2})일?$/.exec(said);
  if (date) {
    const [year, month, now] = today.split('-').map(Number),
      wanted = Number(date[1]);
    if (wanted < 1 || wanted > 31) return '';
    // This month's while it is ahead, else the next month that has it.
    for (let turn = wanted >= now ? 0 : 1; turn < 4; turn++) {
      const key = make(
        year + Math.floor((month - 1 + turn) / 12),
        ((month - 1 + turn) % 12) + 1,
        wanted,
      );
      if (key) return key;
    }
  }
  return '';
}
